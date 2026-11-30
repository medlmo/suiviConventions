import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { usersTable } from "./auth";

/** Durable cleanup intent, committed before writing the corresponding object. */
export const pendingDocumentUploadsTable = pgTable("pending_document_uploads", {
  objectPath: text("object_path").primaryKey(),
  // Deleting an account must not erase the cleanup intent for its files.
  ownerId: integer("owner_id").references(() => usersTable.id, { onDelete: "set null" }),
  state: text("state").notNull().default("storing"),
  generation: text("generation"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull()
    .default(sql`now() + interval '24 hours'`),
}, (table) => [
  index("pending_document_uploads_expiry_idx").on(table.expiresAt),
  check("pending_document_uploads_state_check", sql`${table.state} in ('storing', 'ready')`),
  check("pending_document_uploads_path_check",
    sql`${table.objectPath} ~ '^/objects/documents/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'`),
]);

export const insertPendingDocumentUploadSchema = createInsertSchema(pendingDocumentUploadsTable);
export type PendingDocumentUpload = typeof pendingDocumentUploadsTable.$inferSelect;
export type InsertPendingDocumentUpload = typeof pendingDocumentUploadsTable.$inferInsert;
