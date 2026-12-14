import { and, count, desc, gte, lte, lt } from "drizzle-orm";
import { db, operationalErrorEventsTable } from "@workspace/db";
import { logger } from "./logger";
import { safeErrorFields } from "./error-logging";
import { DocumentSecurityError, type DocumentRejectionReason } from "./document-security-errors";

export const OPERATIONAL_ERROR_RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1_000;

export type OperationalErrorEvent = {
  requestId: string | null;
  method: string | null;
  route: string;
  status: number;
  event: string;
  operation: string;
  errorCode: string;
  reasonCode: DocumentRejectionReason | null;
  errorType: string | null;
  databaseCode: string | null;
  databaseRelation: string | null;
  systemCode: string | null;
  durationMs: number | null;
};

function retentionCutoff(): Date {
  return new Date(Date.now() - OPERATIONAL_ERROR_RETENTION_DAYS * DAY_MS);
}

/** Writes sanitized request-failure metadata without delaying the HTTP response. */
export function recordOperationalError(event: OperationalErrorEvent): void {
  void db.insert(operationalErrorEventsTable).values(event).catch(error => {
    logger.error({
      event: "operations.error_journal.write_failed",
      operation: "operations.error_journal",
      requestId: event.requestId,
      errorCode: "ERROR_JOURNAL_WRITE_FAILED",
      ...safeErrorFields(error),
    }, "Could not persist an operational error event");
  });
}

export function recordBackgroundOperationalError(input: {
  event: string;
  operation: string;
  errorCode: string;
  status?: number;
  reasonCode?: DocumentRejectionReason | null;
  error: unknown;
}): void {
  const details = safeErrorFields(input.error);
  const reasonCode = input.reasonCode ??
    (input.error instanceof DocumentSecurityError ? input.error.reasonCode : null);
  recordOperationalError({
    requestId: null,
    method: null,
    route: `worker:${input.operation}`,
    status: input.status ?? 500,
    event: input.event,
    operation: input.operation,
    errorCode: input.errorCode,
    reasonCode,
    errorType: details.errorType,
    databaseCode: details.databaseCode ?? null,
    databaseRelation: details.databaseRelation ?? null,
    systemCode: details.systemCode ?? null,
    durationMs: null,
  });
}

export async function getOperationalErrorPage(input: {
  limit: number;
  offset: number;
  statusClass?: "client" | "server";
}) {
  const conditions = [gte(operationalErrorEventsTable.occurredAt, retentionCutoff())];
  if (input.statusClass === "client") {
    conditions.push(lte(operationalErrorEventsTable.status, 499));
    conditions.push(gte(operationalErrorEventsTable.status, 400));
  } else if (input.statusClass === "server") {
    conditions.push(gte(operationalErrorEventsTable.status, 500));
  }
  const where = and(...conditions);
  const limit = Math.min(Math.max(1, input.limit), 100);
  const offset = Math.max(0, input.offset);
  const [items, totals] = await Promise.all([
    db.select().from(operationalErrorEventsTable)
      .where(where)
      .orderBy(desc(operationalErrorEventsTable.occurredAt), desc(operationalErrorEventsTable.id))
      .limit(limit)
      .offset(offset),
    db.select({ total: count() }).from(operationalErrorEventsTable).where(where),
  ]);
  return {
    generatedAt: new Date().toISOString(),
    retentionDays: OPERATIONAL_ERROR_RETENTION_DAYS as 30,
    limit,
    offset,
    total: totals[0]?.total ?? 0,
    items: items.map(item => ({ ...item, occurredAt: item.occurredAt.toISOString() })),
  };
}

export async function purgeExpiredOperationalErrors(): Promise<number> {
  const removed = await db.delete(operationalErrorEventsTable)
    .where(lt(operationalErrorEventsTable.occurredAt, retentionCutoff()))
    .returning({ id: operationalErrorEventsTable.id });
  return removed.length;
}
