import { randomUUID } from "node:crypto";
import { and, eq, gt, inArray, lte, sql } from "drizzle-orm";
import { db, conventionsTable, pendingDocumentUploadsTable } from "@workspace/db";
import { ObjectStorageService, type VerifiedDocument } from "./objectStorage";
import { finalizeStagedUpload, type StagedUpload } from "./upload-staging";
import { logger } from "./logger";
import { safeErrorFields } from "./error-logging";
import { recordBackgroundOperationalError } from "./operational-error-journal";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
const storage = new ObjectStorageService();
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const CLEANUP_BATCH_SIZE = 50;

/**
 * The intent is committed BEFORE storage is touched. A stable ID makes retries
 * safe, including a lost response or a failure after the object was created.
 */
export async function finalizeTrackedUpload(upload: StagedUpload): Promise<VerifiedDocument> {
  return finalizeStagedUpload(upload, async (bytes, name) => {
    const id = upload.documentId ??= randomUUID();
    const objectPath = `/objects/documents/${id}`;
    await db.insert(pendingDocumentUploadsTable)
      .values({ objectPath, ownerId: upload.ownerId })
      .onConflictDoNothing();

    return db.transaction(async (tx) => {
      const [pending] = await tx.select().from(pendingDocumentUploadsTable)
        .where(and(
          eq(pendingDocumentUploadsTable.objectPath, objectPath),
          eq(pendingDocumentUploadsTable.ownerId, upload.ownerId),
          gt(pendingDocumentUploadsTable.expiresAt, sql`now()`),
        ))
        .for("update");
      if (!pending) throw new Error("Le dépôt a expiré. Sélectionnez à nouveau le fichier.");
      // Keep the row locked while writing: cleanup cannot race finalization.
      const document = await storage.finalizeUploadedDocument(bytes, name, id);
      await tx.update(pendingDocumentUploadsTable)
        .set({ state: "ready", generation: document.generation })
        .where(eq(pendingDocumentUploadsTable.objectPath, objectPath));
      return document;
    });
  });
}

/** Called within the convention transaction, after its shared advisory lock. */
export async function isPendingUploadOwnedBy(
  tx: Transaction, objectPath: string, ownerId: number,
): Promise<boolean> {
  const [pending] = await tx.select({ objectPath: pendingDocumentUploadsTable.objectPath })
    .from(pendingDocumentUploadsTable)
    .where(and(
      eq(pendingDocumentUploadsTable.objectPath, objectPath),
      eq(pendingDocumentUploadsTable.ownerId, ownerId),
      eq(pendingDocumentUploadsTable.state, "ready"),
      gt(pendingDocumentUploadsTable.expiresAt, sql`now()`),
    ))
    .for("update");
  return !!pending;
}

/** Removing the intent commits or rolls back together with the convention. */
export async function attachPendingDocuments(
  tx: Transaction, documents: readonly { objectPath: string }[],
): Promise<void> {
  const paths = [...new Set(documents.map(document => document.objectPath))];
  if (paths.length) {
    await tx.delete(pendingDocumentUploadsTable)
      .where(inArray(pendingDocumentUploadsTable.objectPath, paths));
  }
}

export async function cleanupExpiredDocumentUploads(): Promise<{
  deleted: number; retained: number; failures: number;
}> {
  const result = { deleted: 0, retained: 0, failures: 0 };
  const candidates = await db.select({ objectPath: pendingDocumentUploadsTable.objectPath })
    .from(pendingDocumentUploadsTable)
    .where(lte(pendingDocumentUploadsTable.expiresAt, sql`now()`))
    .orderBy(pendingDocumentUploadsTable.expiresAt)
    .limit(CLEANUP_BATCH_SIZE);

  for (const candidate of candidates) {
    try {
      const outcome = await db.transaction(async (tx) => {
        // Same lock as convention creation/edit/deletion/purge. No attachment
        // can commit between checking references and deleting the object.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(741024, 1)`);
        const [pending] = await tx.select().from(pendingDocumentUploadsTable)
          .where(and(
            eq(pendingDocumentUploadsTable.objectPath, candidate.objectPath),
            lte(pendingDocumentUploadsTable.expiresAt, sql`now()`),
          ))
          .for("update");
        if (!pending) return "skipped";

        const objectPath = pending.objectPath;
        // Include soft-deleted conventions and the legacy scalar columns.
        const [reference] = await tx.select({ id: conventionsTable.id }).from(conventionsTable)
          .where(sql`(
            ${conventionsTable.documentConvention} = ${objectPath}
            OR ${conventionsTable.pv} = ${objectPath}
            OR ${conventionsTable.documents} @> ${JSON.stringify([{ objectPath }])}::jsonb
          )`)
          .limit(1);
        if (!reference) await storage.deleteDocumentObject(objectPath);
        // On storage/DB failure the intent remains, so the next run retries.
        await tx.delete(pendingDocumentUploadsTable)
          .where(eq(pendingDocumentUploadsTable.objectPath, objectPath));
        return reference ? "retained" : "deleted";
      });
      if (outcome === "deleted") result.deleted++;
      if (outcome === "retained") result.retained++;
    } catch (error) {
      result.failures++;
        recordBackgroundOperationalError({
          event: "document.pending.cleanup_failed",
          operation: "document.pending.cleanup",
          errorCode: "PENDING_UPLOAD_CLEANUP_FAILED",
          error,
        });
      logger.warn({
        event: "document.pending.cleanup_failed",
        operation: "document.pending.cleanup",
        errorCode: "PENDING_UPLOAD_CLEANUP_FAILED",
        ...safeErrorFields(error),
      }, "Abandoned document cleanup will be retried");
    }
  }
  return result;
}

let workerRunning = false;
export function startPendingUploadCleanup(): void {
  const tick = async (): Promise<void> => {
    if (workerRunning) return;
    workerRunning = true;
    try {
      const result = await cleanupExpiredDocumentUploads();
      if (result.deleted || result.retained || result.failures) {
        logger.info({
          event: "document.pending.cleanup_completed",
          operation: "document.pending.cleanup",
          ...result,
        }, "Abandoned document cleanup completed");
      }
    } catch (error) {
      recordBackgroundOperationalError({
        event: "document.pending.worker_failed",
        operation: "document.pending.cleanup",
        errorCode: "PENDING_UPLOAD_CLEANUP_FAILED",
        error,
      });
      logger.error({
        event: "document.pending.worker_failed",
        operation: "document.pending.cleanup",
        errorCode: "PENDING_UPLOAD_CLEANUP_FAILED",
        ...safeErrorFields(error),
      }, "Abandoned document cleanup could not run");
    } finally {
      workerRunning = false;
    }
  };
  void tick();
  const timer = setInterval(() => void tick(), CLEANUP_INTERVAL_MS);
  timer.unref();
}
