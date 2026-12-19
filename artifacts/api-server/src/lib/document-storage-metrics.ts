import { desc, gte, lt, sql } from "drizzle-orm";
import { db, documentStorageMetricsTable } from "@workspace/db";
import { logger } from "./logger";
import { safeErrorFields } from "./error-logging";

export const DOCUMENT_STORAGE_METRIC_RETENTION_DAYS = 30;

export const DOCUMENT_STORAGE_OPERATIONS = [
  "upload_transfer",
  "validation_wait",
  "structure_check",
  "document_upload",
  "upload_total",
  "document_download",
  "document_delete",
  "quarantine_download",
  "quarantine_delete",
] as const;

export type DocumentStorageOperation = typeof DOCUMENT_STORAGE_OPERATIONS[number];

const DAY_MS = 24 * 60 * 60 * 1_000;
const MAX_DURATION_MS = 2_147_483_647;

export async function measureDocumentStorageOperation<T>(
  operation: DocumentStorageOperation,
  action: () => Promise<T>,
  getBytesProcessed?: (result: T) => number,
): Promise<T> {
  const startedAt = performance.now();
  let success = false;
  let bytesProcessed = 0;
  try {
    const result = await action();
    success = true;
    bytesProcessed = getBytesProcessed?.(result) ?? 0;
    return result;
  } finally {
    recordDocumentStorageMetric({
      operation,
      durationMs: performance.now() - startedAt,
      bytesProcessed,
      success,
    });
  }
}

function retentionCutoff(): Date {
  return new Date(Date.now() - DOCUMENT_STORAGE_METRIC_RETENTION_DAYS * DAY_MS);
}

/** Records only operation, duration, bytes, and outcome; never paths, names, or user IDs. */
export function recordDocumentStorageMetric(input: {
  operation: DocumentStorageOperation;
  durationMs: number;
  bytesProcessed?: number;
  success: boolean;
}): void {
  const durationMs = Math.min(MAX_DURATION_MS, Math.max(0, Math.round(input.durationMs)));
  const bytesProcessed = input.success
    ? Math.max(0, Math.round(input.bytesProcessed ?? 0))
    : 0;

  void db.insert(documentStorageMetricsTable).values({
    operation: input.operation,
    durationMs,
    bytesProcessed,
    success: input.success,
  }).catch(error => {
    logger.error({
      event: "document.storage_metrics.write_failed",
      operation: "document.storage_metrics",
      errorCode: "DOCUMENT_STORAGE_METRIC_WRITE_FAILED",
      ...safeErrorFields(error),
    }, "Could not persist document storage performance metric");
  });
}

export async function getAdminDocumentStorageMetrics() {
  const rows = await db.select({
    operation: documentStorageMetricsTable.operation,
    requestCount: sql<number>`COUNT(*)::int`,
    failedCount: sql<number>`COUNT(*) FILTER (WHERE ${documentStorageMetricsTable.success} = FALSE)::int`,
    averageDurationMs: sql<number>`ROUND(AVG(${documentStorageMetricsTable.durationMs}))::int`,
    p50DurationMs: sql<number>`ROUND(percentile_cont(0.50) WITHIN GROUP (ORDER BY ${documentStorageMetricsTable.durationMs})::numeric)::int`,
    p95DurationMs: sql<number>`ROUND(percentile_cont(0.95) WITHIN GROUP (ORDER BY ${documentStorageMetricsTable.durationMs})::numeric)::int`,
    maxDurationMs: sql<number>`MAX(${documentStorageMetricsTable.durationMs})::int`,
    bytesProcessed: sql<number>`COALESCE(SUM(${documentStorageMetricsTable.bytesProcessed}), 0)::float8`,
  }).from(documentStorageMetricsTable)
    .where(gte(documentStorageMetricsTable.occurredAt, retentionCutoff()))
    .groupBy(documentStorageMetricsTable.operation)
    .orderBy(desc(sql`COUNT(*)`));

  return {
    generatedAt: new Date().toISOString(),
    retentionDays: DOCUMENT_STORAGE_METRIC_RETENTION_DAYS as 30,
    operations: rows.map(row => ({
      operation: row.operation,
      requestCount: Number(row.requestCount),
      failedCount: Number(row.failedCount),
      averageDurationMs: Number(row.averageDurationMs),
      p50DurationMs: Number(row.p50DurationMs),
      p95DurationMs: Number(row.p95DurationMs),
      maxDurationMs: Number(row.maxDurationMs),
      bytesProcessed: Number(row.bytesProcessed),
    })),
  };
}

export async function purgeExpiredDocumentStorageMetrics(): Promise<number> {
  const removed = await db.delete(documentStorageMetricsTable)
    .where(lt(documentStorageMetricsTable.occurredAt, retentionCutoff()))
    .returning({ id: documentStorageMetricsTable.id });
  return removed.length;
}
