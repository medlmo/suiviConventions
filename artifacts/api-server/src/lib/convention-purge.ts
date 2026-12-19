import { and, eq, isNotNull, lt, lte, ne, sql } from "drizzle-orm";
import { db, conventionsTable, conventionPurgeQueueTable } from "@workspace/db";
import { ObjectStorageService } from "./objectStorage";
import { getConventionDocuments } from "./document-history-mapper";
import { logger } from "./logger";
import { safeErrorFields } from "./error-logging";
import { recordBackgroundOperationalError } from "./operational-error-journal";

const RETENTION_MS = 5 * 24 * 60 * 60 * 1000;
const BATCH_SIZE = 50;
const DOCUMENT_OBJECT_PATH = /^\/objects\/documents\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const storage = new ObjectStorageService();

type DatabaseExecutor = Pick<typeof db, "insert">;

/**
 * Enqueue detached managed document objects in the durable purge queue with a
 * 5-day retention window, committed atomically inside the convention edit
 * transaction. Shared-reference checks run before any physical deletion.
 */
export async function enqueueDetachedDocumentsForPurge(
  tx: DatabaseExecutor,
  objectPaths: Iterable<string>,
): Promise<void> {
  const managedPaths = [...new Set(objectPaths)].filter(path => DOCUMENT_OBJECT_PATH.test(path)).sort();
  if (managedPaths.length === 0) return;

  const purgeAfter = new Date(Date.now() + RETENTION_MS);
  for (const objectPath of managedPaths) {
    await tx.insert(conventionPurgeQueueTable)
      .values({ objectPath, purgeAfter })
      .onConflictDoUpdate({
        target: conventionPurgeQueueTable.objectPath,
        set: {
          purgeAfter: sql`GREATEST(${conventionPurgeQueueTable.purgeAfter}, ${purgeAfter})`,
        },
      });
  }
}

export type ConventionPurgeResult = {
  conventionsDeleted: number;
  documentObjectsProcessed: number;
  sharedObjectsRetained: number;
  unmanagedDocumentPaths: number;
  failures: number;
};

let purgeInProgress = false;

/**
 * Purge les conventions supprimées depuis au moins cinq jours.
 * Les fichiers sont placés dans une file SQL durable, puis supprimés après
 * validation de la suppression de la convention.
 * Les entrées d'audit suivent leur rétention indépendante de 30 jours; les
 * preuves minimales d'échéance sont supprimées avec la convention.
 */
export async function purgeDeletedConventions(): Promise<ConventionPurgeResult> {
  const result: ConventionPurgeResult = {
    conventionsDeleted: 0,
    documentObjectsProcessed: 0,
    sharedObjectsRetained: 0,
    unmanagedDocumentPaths: 0,
    failures: 0,
  };
  if (purgeInProgress) return result;

  purgeInProgress = true;
  try {
    const cutoff = new Date(Date.now() - RETENTION_MS);
    const candidates = await db.select({ id: conventionsTable.id })
      .from(conventionsTable)
      .where(and(isNotNull(conventionsTable.deletedAt), lt(conventionsTable.deletedAt, cutoff)))
      .orderBy(conventionsTable.deletedAt, conventionsTable.id)
      .limit(BATCH_SIZE);

    for (const candidate of candidates) {
      try {
        const outcome = await db.transaction(async (tx) => {
          // Serialize purge with convention creation, edits, and soft deletion,
          // which use the same application-wide advisory lock.
          await tx.execute(sql`SELECT pg_advisory_xact_lock(741024, 1)`);
          const [current] = await tx.select().from(conventionsTable)
            .where(and(
              eq(conventionsTable.id, candidate.id),
              isNotNull(conventionsTable.deletedAt),
              lt(conventionsTable.deletedAt, cutoff),
            ))
            .for("update");
          if (!current) return { kind: "skipped" as const, objectsProcessed: 0, sharedRetained: 0, unmanaged: 0 };

          const allPaths = [...new Set(getConventionDocuments(current).map(document => document.objectPath))];
          const managedPaths = allPaths.filter(path => DOCUMENT_OBJECT_PATH.test(path));
          let sharedRetained = 0;

          for (const objectPath of managedPaths) {
            const [reference] = await tx.select({ id: conventionsTable.id })
              .from(conventionsTable)
              .where(and(
                ne(conventionsTable.id, current.id),
                sql`
                  (
                    ${conventionsTable.documentConvention} = ${objectPath}
                    OR ${conventionsTable.pv} = ${objectPath}
                    OR EXISTS (
                      SELECT 1
                      FROM jsonb_array_elements(
                        CASE
                          WHEN jsonb_typeof(${conventionsTable.documents}) = 'array'
                            THEN ${conventionsTable.documents}
                          ELSE '[]'::jsonb
                        END
                      ) AS document
                      WHERE document->>'objectPath' = ${objectPath}
                    )
                  )
                `,
              ))
              .limit(1);
            if (reference) {
              sharedRetained++;
              continue;
            }
            // Commit a durable delete intent with the convention row. Storage
            // is never touched before this SQL transaction commits.
            await tx.insert(conventionPurgeQueueTable)
              .values({ objectPath })
              .onConflictDoNothing();
          }

          const [deleted] = await tx.delete(conventionsTable)
            .where(and(
              eq(conventionsTable.id, current.id),
              isNotNull(conventionsTable.deletedAt),
              lt(conventionsTable.deletedAt, cutoff),
            ))
            .returning({ id: conventionsTable.id });

          return deleted
            ? {
                kind: "deleted" as const,
                sharedRetained,
                unmanaged: allPaths.length - managedPaths.length,
              }
            : { kind: "skipped" as const, sharedRetained: 0, unmanaged: 0 };
        });

        if (outcome.kind === "deleted") {
          result.conventionsDeleted++;
          result.sharedObjectsRetained += outcome.sharedRetained;
          result.unmanagedDocumentPaths += outcome.unmanaged;
        }
      } catch (error) {
        result.failures++;
        recordBackgroundOperationalError({
          event: "conventions.purge.item_failed",
          operation: "conventions.purge",
          errorCode: "CONVENTION_PURGE_FAILED",
          error,
        });
        logger.error({
          event: "conventions.purge.item_failed",
          operation: "conventions.purge",
          conventionId: candidate.id,
          errorCode: "CONVENTION_PURGE_FAILED",
          ...safeErrorFields(error),
        }, "Failed to purge a soft-deleted convention");
      }
    }

    const queuedResult = await processQueuedDocumentPurges();
    result.documentObjectsProcessed += queuedResult.processed;
    result.sharedObjectsRetained += queuedResult.sharedRetained;
    result.failures += queuedResult.failures;
    return result;
  } finally {
    purgeInProgress = false;
  }
}

/**
 * Remove objects only after the convention deletion has committed. The same
 * advisory lock serializes this check with convention edits and attachments.
 * A storage or SQL failure leaves the queue row for a later retry.
 */
async function processQueuedDocumentPurges(): Promise<{
  processed: number;
  sharedRetained: number;
  failures: number;
}> {
  const result = { processed: 0, sharedRetained: 0, failures: 0 };
  const now = new Date();
  const queuedObjects = await db.select({ objectPath: conventionPurgeQueueTable.objectPath })
    .from(conventionPurgeQueueTable)
    .where(lte(conventionPurgeQueueTable.purgeAfter, now))
    .orderBy(conventionPurgeQueueTable.purgeAfter, conventionPurgeQueueTable.queuedAt, conventionPurgeQueueTable.objectPath)
    .limit(BATCH_SIZE);

  for (const queued of queuedObjects) {
    try {
      const outcome = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(741024, 1)`);
        const [current] = await tx.select()
          .from(conventionPurgeQueueTable)
          .where(and(
            eq(conventionPurgeQueueTable.objectPath, queued.objectPath),
            lte(conventionPurgeQueueTable.purgeAfter, new Date()),
          ))
          .for("update");
        if (!current) return "skipped" as const;

        // A path may have become referenced since it entered the queue. Keep
        // the shared object and discard only the now-obsolete purge request.
        const [reference] = await tx.select({ id: conventionsTable.id })
          .from(conventionsTable)
          .where(sql`
            ${conventionsTable.documentConvention} = ${current.objectPath}
            OR ${conventionsTable.pv} = ${current.objectPath}
            OR EXISTS (
              SELECT 1
              FROM jsonb_array_elements(
                CASE
                  WHEN jsonb_typeof(${conventionsTable.documents}) = 'array'
                    THEN ${conventionsTable.documents}
                  ELSE '[]'::jsonb
                END
              ) AS document
              WHERE document->>'objectPath' = ${current.objectPath}
            )
          `)
          .limit(1);
        if (reference) {
          await tx.delete(conventionPurgeQueueTable)
            .where(eq(conventionPurgeQueueTable.objectPath, current.objectPath));
          return "shared" as const;
        }

        // Storage deletion is idempotent (ignoreNotFound). If the SQL commit
        // fails after deletion, the queue row remains and a retry is safe.
        await storage.deleteDocumentObject(current.objectPath);
        await tx.delete(conventionPurgeQueueTable)
          .where(eq(conventionPurgeQueueTable.objectPath, current.objectPath));
        return "processed" as const;
      });
      if (outcome === "processed") result.processed++;
      if (outcome === "shared") result.sharedRetained++;
    } catch (error) {
      result.failures++;
      recordBackgroundOperationalError({
        event: "conventions.purge.object_failed",
        operation: "conventions.purge",
        errorCode: "CONVENTION_PURGE_FAILED",
        error,
      });
      logger.error({
        event: "conventions.purge.object_failed",
        operation: "conventions.purge",
        errorCode: "CONVENTION_PURGE_FAILED",
        ...safeErrorFields(error),
      }, "Queued document object purge will be retried");
    }
  }

  return result;
}
