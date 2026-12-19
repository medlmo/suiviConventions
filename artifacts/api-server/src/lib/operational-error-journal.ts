import type { OpenApiTypes } from "@workspace/api-zod";
import { and, count, desc, eq, getTableColumns, gte, lte, lt, ne, sql } from "drizzle-orm";
import { db, operationalErrorEventsTable } from "@workspace/db";
import { logger } from "./logger";
import { safeErrorFields, type SafeErrorFields } from "./error-logging";

export const OPERATIONAL_ERROR_RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1_000;

type OperationalErrorEvent = Partial<SafeErrorFields> & {
  requestId: string | null;
  method: string | null;
  route: string;
  status: number;
  event: string;
  operation: string;
  errorCode: string;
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
  error: unknown;
}): void {
  recordOperationalError({
    ...safeErrorFields(input.error),
    requestId: null,
    method: null,
    route: `worker:${input.operation}`,
    status: input.status ?? 500,
    event: input.event,
    operation: input.operation,
    errorCode: input.errorCode,
    durationMs: null,
  });
}

// Même règle pour le badge et le filtre, y compris sur les événements déjà stockés.
// Le filtrage précède la pagination. Un 401 de connexion reste visible dans les incidents.
const events = operationalErrorEventsTable;
const category = sql<OpenApiTypes.OperationalEventCategory>`CASE
  WHEN ${events.status} >= 500 THEN 'technical'
  WHEN ${events.errorCode} = 'DOCUMENT_REJECTED' THEN 'document'
  WHEN ${events.status} = 401 AND ${events.method} = 'GET' AND ${events.route} = '/auth/me' THEN 'session'
  WHEN ${events.status} IN (401, 403) OR (${events.route} = '/auth/login' AND ${events.status} = 429)
    THEN 'security'
  ELSE 'request'
END`;

export async function getOperationalErrorPage(input: {
  category?: OpenApiTypes.GetAdminOperationalErrorsCategory;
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
  if (input.category === "incidents") conditions.push(ne(category, "session"));
  else if (input.category) conditions.push(eq(category, input.category));
  const where = and(...conditions);
  const limit = Math.min(Math.max(1, input.limit), 100);
  const offset = Math.max(0, input.offset);
  const [items, totals] = await Promise.all([
    db.select({ ...getTableColumns(events), category }).from(events)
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
