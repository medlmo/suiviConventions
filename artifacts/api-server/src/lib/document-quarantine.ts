import { createQuarantineWorker } from "./quarantine-scheduler";
import { pool } from "@workspace/db";
import {
  InvalidDocumentError,
  ObjectStorageService,
  validateUploadBytes,
  type VerifiedDocument,
} from "./objectStorage";
import { DocumentSecurityError } from "./document-security-errors";
import { logger } from "./logger";
import { safeErrorFields } from "./error-logging";
import { recordBackgroundOperationalError } from "./operational-error-journal";

const CLEANUP_RETRY_MS = 60 * 60 * 1000;
const RETRY_MS = 60 * 1000;
const LEASE_MS = 4 * 60 * 1000;
const WORKER_INTERVAL_MS = 15 * 1000;
const objectStorage = new ObjectStorageService();

export type QuarantineState = "pending" | "scanning" | "ready" | "rejected";

type QuarantineRow = {
  id: string;
  owner_id: number;
  name: string;
  content_type: string;
  size: number;
  state: QuarantineState | "storing";
  expires_at: Date;
  document_object_path: string | null;
  document_generation: string | null;
};

export async function getQuarantineStatus(
  uploadId: string,
  ownerId: number,
): Promise<{
  status: QuarantineState;
  expiresAt: string;
  document?: VerifiedDocument;
} | null> {
  const { rows } = await pool.query<QuarantineRow>(
    `SELECT id, owner_id, name, content_type, size, state, expires_at,
            document_object_path, document_generation
     FROM quarantined_document_uploads
     WHERE id = $1 AND owner_id = $2 AND expires_at > now()`,
    [uploadId, ownerId],
  );
  const row = rows[0];
  if (!row) return null;
  // A legacy row may have been restored since the last empty check.
  startQuarantinedUploadWorker();
  if (row.state === "storing") return null;
  if (row.state === "ready" && row.document_object_path && row.document_generation) {
    return {
      status: "ready",
      expiresAt: row.expires_at.toISOString(),
      document: {
        objectPath: row.document_object_path,
        name: row.name,
        contentType: row.content_type,
        size: row.size,
        generation: row.document_generation,
      },
    };
  }
  return { status: row.state, expiresAt: row.expires_at.toISOString() };
}

async function claimNext(): Promise<QuarantineRow | undefined> {
  const { rows } = await pool.query<QuarantineRow>(
    `WITH candidate AS (
       SELECT id
       FROM quarantined_document_uploads
       WHERE expires_at > now()
         AND (
           (state = 'pending' AND next_attempt_at <= now())
           OR (state = 'scanning' AND lease_expires_at <= now())
         )
       ORDER BY created_at
       FOR UPDATE SKIP LOCKED
       LIMIT 1
     )
     UPDATE quarantined_document_uploads AS upload
     SET state = 'scanning',
         attempts = attempts + 1,
         lease_expires_at = now() + ($1 * interval '1 millisecond'),
         updated_at = now()
     FROM candidate
     WHERE upload.id = candidate.id
     RETURNING upload.id, upload.owner_id, upload.name, upload.content_type,
               upload.size, upload.state, upload.expires_at,
               upload.document_object_path, upload.document_generation`,
    [LEASE_MS],
  );
  return rows[0];
}

async function setRetry(id: string, error: unknown): Promise<void> {
  const code = error instanceof DocumentSecurityError ? error.code : "PROCESSING_FAILED";
  await pool.query(
    `UPDATE quarantined_document_uploads
     SET state = 'pending', next_attempt_at = now() + ($2 * interval '1 millisecond'),
         lease_expires_at = NULL, updated_at = now()
     WHERE id = $1 AND state = 'scanning'`,
    [id, RETRY_MS],
  );
  logger.warn({
    event: "document.quarantine.retry",
    operation: "document.quarantine",
    errorCode: code,
    ...safeErrorFields(error),
  }, "Pending document validation will be retried");
}

async function markQuarantinedUploadRejected(row: QuarantineRow): Promise<void> {
  await pool.query(
    `UPDATE quarantined_document_uploads
     SET state = 'rejected', lease_expires_at = NULL, updated_at = now()
     WHERE id = $1 AND state = 'scanning'`,
    [row.id],
  );
  await objectStorage.deleteQuarantinedUpload(row.id).catch(error => {
    logger.warn({
      event: "document.quarantine.delete.failed",
      operation: "document.quarantine",
      errorCode: "QUARANTINE_DELETE_FAILED",
      ...safeErrorFields(error),
    }, "Rejected quarantined file could not be removed immediately");
  });
}

async function processOneQuarantinedUpload(): Promise<void> {
  const row = await claimNext();
  if (!row) return;
  try {
    const bytes = await objectStorage.readQuarantinedUpload(row.id);
    validateUploadBytes(row.name, bytes);
    const document = await objectStorage.finalizeUploadedDocument(bytes, row.name, row.id);
    await pool.query(
      `UPDATE quarantined_document_uploads
       SET state = 'ready', document_object_path = $2, document_generation = $3,
           lease_expires_at = NULL, updated_at = now()
       WHERE id = $1 AND state = 'scanning'`,
      [row.id, document.objectPath, document.generation],
    );
    await objectStorage.deleteQuarantinedUpload(row.id).catch(error => {
      logger.warn({
        event: "document.quarantine.delete.failed",
        operation: "document.quarantine",
        errorCode: "QUARANTINE_DELETE_FAILED",
        ...safeErrorFields(error),
      }, "Clean quarantined file could not be removed immediately");
    });
    logger.info({
      event: "document.quarantine.structure.completed",
      operation: "document.quarantine",
      uploadId: row.id,
    }, "Pending document passed structure validation");
  } catch (error) {
    const rejected = error instanceof DocumentSecurityError && error.code === "DOCUMENT_REJECTED";
    if (rejected || error instanceof InvalidDocumentError) {
      const incident = {
        event: "document.quarantine.structure.rejected",
        operation: "document.quarantine",
      };
      if (rejected) {
        recordBackgroundOperationalError({ ...incident, errorCode: error.code, status: error.status, error });
      }
      await markQuarantinedUploadRejected(row);
      logger.warn({
        ...incident,
        uploadId: row.id,
        ...safeErrorFields(error),
      }, "Pending document failed structure validation");
      return;
    }
    await setRetry(row.id, error);
  }
}

async function cleanupExpiredQuarantinedUploads(): Promise<boolean> {
  let failed = false;
  const { rows } = await pool.query<{
    id: string;
    state: QuarantineState | "storing";
    document_object_path: string | null;
  }>(
    `SELECT id, state, document_object_path FROM quarantined_document_uploads
     WHERE expires_at <= now()
       AND (state <> 'scanning' OR lease_expires_at IS NULL OR lease_expires_at <= now())
     ORDER BY expires_at
     LIMIT 50`,
  );
  for (const row of rows) {
    try {
      await objectStorage.deleteQuarantinedUpload(row.id);
      if (row.state === "ready" && row.document_object_path) {
        const { rows: references } = await pool.query<{ referenced: boolean }>(
          `SELECT EXISTS (
             SELECT 1 FROM conventions
             WHERE document_convention = $1
                OR pv = $1
                OR documents @> $2::jsonb
           ) AS referenced`,
          [row.document_object_path, JSON.stringify([{ objectPath: row.document_object_path }])],
        );
        if (!references[0]?.referenced) {
          await objectStorage.deleteDocumentObject(row.document_object_path);
        }
      }
      await pool.query("DELETE FROM quarantined_document_uploads WHERE id = $1", [row.id]);
    } catch (error) {
      failed = true;
      logger.warn({
        event: "document.quarantine.expiry_cleanup.failed",
        operation: "document.quarantine",
        errorCode: "QUARANTINE_CLEANUP_FAILED",
        ...safeErrorFields(error),
      }, "Expired quarantined upload could not be fully removed");
    }
  }
  return failed;
}

// Use the database clock for both deadlines and eligibility. All states,
// including ready/rejected/storing, still require expiry cleanup.
async function readDeadlines() {
  const { rows } = await pool.query<{ work_ms: number | null; cleanup_ms: number | null }>(
    `SELECT
       CEIL(EXTRACT(EPOCH FROM (MIN(CASE
         WHEN state = 'pending' THEN next_attempt_at
         WHEN state = 'scanning' THEN lease_expires_at
       END) FILTER (WHERE expires_at > now()) - now())) * 1000)::float8 AS work_ms,
       CEIL(EXTRACT(EPOCH FROM (MIN(CASE
         WHEN state = 'scanning' THEN GREATEST(expires_at, lease_expires_at)
         ELSE expires_at
       END) - now())) * 1000)::float8 AS cleanup_ms
     FROM quarantined_document_uploads`,
  );
  const deadlines = rows[0];
  if (!deadlines) throw new Error("Missing quarantine deadlines");
  return deadlines;
}

let cleanupRetryAt = 0;

export async function runQuarantineCycle(): Promise<number | null> {
  let deadlines = await readDeadlines();
  const cleanupDue = deadlines.cleanup_ms !== null && deadlines.cleanup_ms <= 0
    && Date.now() >= cleanupRetryAt;
  const workDue = deadlines.work_ms !== null && deadlines.work_ms <= 0;

  if (cleanupDue) {
    const failed = await cleanupExpiredQuarantinedUploads();
    cleanupRetryAt = failed ? Date.now() + CLEANUP_RETRY_MS : 0;
  }
  if (workDue) await processOneQuarantinedUpload();
  if (cleanupDue || workDue) deadlines = await readDeadlines();

  // expires_at is mandatory. Only an empty table returns a null cleanup deadline.
  if (deadlines.cleanup_ms === null) return null;
  const cleanupDelay = Math.max(deadlines.cleanup_ms, cleanupRetryAt - Date.now());
  const next = Math.min(deadlines.work_ms ?? Infinity, cleanupDelay);
  return Math.max(WORKER_INTERVAL_MS, next);
}

export const startQuarantinedUploadWorker = createQuarantineWorker(
  runQuarantineCycle,
  (error, retryMs) => {
    const incident = {
      event: "document.quarantine.worker.failed",
      operation: "document.quarantine",
      errorCode: "QUARANTINE_WORKER_FAILED",
    };
    recordBackgroundOperationalError({ ...incident, error });
    logger.error({
      ...incident,
      retryMs,
      ...safeErrorFields(error),
    }, "Quarantined upload worker failed");
  },
  () => logger.info({
    event: "document.quarantine.drained",
    operation: "document.quarantine",
  }, "Legacy quarantine is empty, worker stopped"),
);
