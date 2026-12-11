import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Durable intents to remove document objects after a convention was permanently
 * deleted or after an attachment was explicitly detached from a convention.
 */
export const conventionPurgeQueueTable = pgTable(
  "convention_purge_queue",
  {
    objectPath: text("object_path").primaryKey(),
    queuedAt: timestamp("queued_at", { withTimezone: true }).notNull().defaultNow(),
    purgeAfter: timestamp("purge_after", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("convention_purge_queue_queued_at_idx").on(table.queuedAt),
    index("convention_purge_queue_purge_after_idx").on(table.purgeAfter),
  ],
);
