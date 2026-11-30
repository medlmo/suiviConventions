import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Durable intents to remove document objects after their convention was
 * committed as permanently deleted.
 */
export const conventionPurgeQueueTable = pgTable(
  "convention_purge_queue",
  {
    objectPath: text("object_path").primaryKey(),
    queuedAt: timestamp("queued_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("convention_purge_queue_queued_at_idx").on(table.queuedAt),
  ],
);
