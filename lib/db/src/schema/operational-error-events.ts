import { index, integer, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

/** Sanitized HTTP error journal; excludes request bodies, query strings and user identifiers. */
export const operationalErrorEventsTable = pgTable("operational_error_events", {
  id: serial("id").primaryKey(),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  requestId: text("request_id"),
  method: text("method"),
  route: text("route").notNull(),
  status: integer("status").notNull(),
  event: text("event").notNull(),
  operation: text("operation").notNull(),
  errorCode: text("error_code").notNull(),
  reasonCode: text("reason_code"),
  errorType: text("error_type"),
  databaseCode: text("database_code"),
  databaseRelation: text("database_relation"),
  databaseRoutine: text("database_routine"),
  databaseSeverity: text("database_severity"),
  databaseConstraint: text("database_constraint"),
  databaseMessage: text("database_message"),
  systemCode: text("system_code"),
  durationMs: integer("duration_ms"),
}, (table) => [
  index("operational_error_events_occurred_idx").on(table.occurredAt),
  index("operational_error_events_status_occurred_idx").on(table.status, table.occurredAt),
]);
