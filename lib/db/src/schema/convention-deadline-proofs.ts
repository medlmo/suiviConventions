import { boolean, date, integer, pgTable } from "drizzle-orm/pg-core";
import { conventionsTable } from "./conventions";

/** Minimal evidence used to keep the "Tenu" alert stable after audit retention. */
export const conventionDeadlineProofsTable = pgTable("convention_deadline_proofs", {
  conventionId: integer("convention_id")
    .primaryKey()
    .references(() => conventionsTable.id, { onDelete: "cascade" }),
  committeeDate: date("committee_date", { mode: "string" }).notNull(),
  metDeadline: boolean("met_deadline").notNull(),
});
