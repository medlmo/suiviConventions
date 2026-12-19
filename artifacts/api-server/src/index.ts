import { pool } from "@workspace/db";
import app from "./app";
import { logger } from "./lib/logger";
import { bootstrapAdmin, cleanExpiredSessions } from "./lib/auth";
import { safeErrorFields } from "./lib/error-logging";
import { purgeDeletedConventions } from "./lib/convention-purge";
import { backfillCommitteeDeadlineProofs } from "./lib/convention-deadline-proofs";
import { purgeExpiredConventionAudit } from "./lib/convention-audit-retention";
import { startQuarantinedUploadWorker } from "./lib/document-quarantine";
import { startPendingUploadCleanup } from "./lib/pending-document-uploads";
import { startCommitteeMailReminderWorker } from "./lib/committee-mail-reminders";
import {
  purgeExpiredOperationalErrors,
  recordBackgroundOperationalError,
} from "./lib/operational-error-journal";
import { purgeExpiredDocumentStorageMetrics } from "./lib/document-storage-metrics";

const SESSION_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const CONVENTION_PURGE_INTERVAL_MS = 24 * 60 * 60 * 1000;
const ERROR_JOURNAL_CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;
const CONVENTION_AUDIT_CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;

// node-postgres has already removed the failed idle connection when this fires.
// Report to application logs first, since the database journal may be unavailable.
pool.on("error", error => {
  const incident = {
    event: "database.pool.idle_connection.failed",
    operation: "database.pool.idle_connection",
    errorCode: "IDLE_DATABASE_CONNECTION_LOST",
  };
  logger.warn({ ...incident, ...safeErrorFields(error) }, "Idle PostgreSQL connection lost");
  recordBackgroundOperationalError({ ...incident, error });
});

function fatalStartup(error: unknown, event: string, operation: string): void {
  logger.fatal({ event, operation, errorCode: "STARTUP_FAILED", ...safeErrorFields(error) }, "Server cannot start");
  logger.flush(() => process.exit(1));
}

async function start(): Promise<void> {
  const port = Number(process.env["PORT"]);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new RangeError("A valid PORT is required.");
  }
  await bootstrapAdmin();
  await backfillCommitteeDeadlineProofs();
  app.listen(port, (err) => {
    if (err) {
      fatalStartup(err, "server.listen.failed", "server.listen");
      return;
    }

    logger.info({ event: "server.started", operation: "server.listen", port }, "Server listening");
    // Continue any uploads that were in the old quarantine flow across deployment.
    startQuarantinedUploadWorker();
    startPendingUploadCleanup();
    startCommitteeMailReminderWorker();

    const cleanupSessions = async (): Promise<void> => {
      try {
        const count = await cleanExpiredSessions();
        if (count > 0) {
          logger.info({ event: "sessions.cleanup.completed", operation: "sessions.cleanup", count }, "Expired sessions cleaned");
        }
      } catch (cleanupError) {
        recordBackgroundOperationalError({
          event: "sessions.cleanup.failed",
          operation: "sessions.cleanup",
          errorCode: "SESSION_CLEANUP_FAILED",
          error: cleanupError,
        });
        logger.error({
          event: "sessions.cleanup.failed", operation: "sessions.cleanup",
          errorCode: "SESSION_CLEANUP_FAILED", ...safeErrorFields(cleanupError),
        }, "Failed to clean expired sessions");
      }
    };

    void cleanupSessions();
    const cleanupTimer = setInterval(() => void cleanupSessions(), SESSION_CLEANUP_INTERVAL_MS);
    cleanupTimer.unref();

    const purgeConventions = async (): Promise<void> => {
      try {
        const result = await purgeDeletedConventions();
        if (
          result.conventionsDeleted > 0 ||
          result.sharedObjectsRetained > 0 ||
          result.unmanagedDocumentPaths > 0 ||
          result.failures > 0
        ) {
          logger.info({
            event: "conventions.purge.completed",
            operation: "conventions.purge",
            ...result,
          }, "Soft-deleted convention purge completed");
        }
      } catch (purgeError) {
        recordBackgroundOperationalError({
          event: "conventions.purge.failed",
          operation: "conventions.purge",
          errorCode: "CONVENTION_PURGE_FAILED",
          error: purgeError,
        });
        logger.error({
          event: "conventions.purge.failed",
          operation: "conventions.purge",
          errorCode: "CONVENTION_PURGE_FAILED",
          ...safeErrorFields(purgeError),
        }, "Failed to run soft-deleted convention purge");
      }
    };

    void purgeConventions();
    const purgeTimer = setInterval(() => void purgeConventions(), CONVENTION_PURGE_INTERVAL_MS);
    purgeTimer.unref();

    const purgeErrorJournal = async (): Promise<void> => {
      try {
        const [removedErrors, removedStorageMetrics] = await Promise.all([
          purgeExpiredOperationalErrors(),
          purgeExpiredDocumentStorageMetrics(),
        ]);
        if (removedErrors > 0) {
          logger.info({
            event: "operations.error_journal.purged",
            operation: "operations.error_journal.cleanup",
            removed: removedErrors,
          }, "Expired operational error events removed");
        }
        if (removedStorageMetrics > 0) {
          logger.info({
            event: "document.storage_metrics.purged",
            operation: "document.storage_metrics.cleanup",
            removed: removedStorageMetrics,
          }, "Expired document storage metrics removed");
        }
      } catch (cleanupError) {
        logger.error({
          event: "operations.error_journal.purge_failed",
          operation: "operations.error_journal.cleanup",
          errorCode: "ERROR_JOURNAL_PURGE_FAILED",
          ...safeErrorFields(cleanupError),
        }, "Failed to remove expired operational error events");
      }
    };
    void purgeErrorJournal();
    const errorJournalTimer = setInterval(() => void purgeErrorJournal(), ERROR_JOURNAL_CLEANUP_INTERVAL_MS);
    errorJournalTimer.unref();

    const purgeConventionAudit = async (): Promise<void> => {
      try {
        const removed = await purgeExpiredConventionAudit();
        if (removed > 0) {
          logger.info({
            event: "convention.audit.purged",
            operation: "convention.audit.cleanup",
            removed,
          }, "Expired convention audit entries removed");
        }
      } catch (cleanupError) {
        recordBackgroundOperationalError({
          event: "convention.audit.purge_failed",
          operation: "convention.audit.cleanup",
          errorCode: "CONVENTION_AUDIT_PURGE_FAILED",
          error: cleanupError,
        });
        logger.error({
          event: "convention.audit.purge_failed",
          operation: "convention.audit.cleanup",
          errorCode: "CONVENTION_AUDIT_PURGE_FAILED",
          ...safeErrorFields(cleanupError),
        }, "Failed to remove expired convention audit entries");
      }
    };
    void purgeConventionAudit();
    const conventionAuditTimer = setInterval(
      () => void purgeConventionAudit(),
      CONVENTION_AUDIT_CLEANUP_INTERVAL_MS,
    );
    conventionAuditTimer.unref();
  });
}

start().catch((err: unknown) => {
  fatalStartup(err, "server.initialization.failed", "server.initialize");
});
