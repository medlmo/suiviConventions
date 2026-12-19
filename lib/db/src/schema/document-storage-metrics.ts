import { index, integer, pgTable, serial, text, timestamp, boolean, bigint } from "drizzle-orm/pg-core";

/** Per-operation App Storage timings. Deliberately excludes document and user identifiers. */
export const documentStorageMetricsTable = pgTable("document_storage_metrics", {
  id: serial("id").primaryKey(),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  operation: text("operation").notNull(),
  durationMs: integer("duration_ms").notNull(),
  bytesProcessed: bigint("bytes_processed", { mode: "number" }).notNull().default(0),
  success: boolean("success").notNull(),
}, (table) => [
  index("document_storage_metrics_occurred_idx").on(table.occurredAt),
  index("document_storage_metrics_operation_occurred_idx").on(table.operation, table.occurredAt),
]);
