import { lt } from "drizzle-orm";
import { db, conventionAuditTable } from "@workspace/db";

export const CONVENTION_AUDIT_RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1_000;

export function conventionAuditRetentionCutoff(): Date {
  return new Date(Date.now() - CONVENTION_AUDIT_RETENTION_DAYS * DAY_MS);
}

export async function purgeExpiredConventionAudit(): Promise<number> {
  const removed = await db.delete(conventionAuditTable)
    .where(lt(conventionAuditTable.createdAt, conventionAuditRetentionCutoff()))
    .returning({ id: conventionAuditTable.id });
  return removed.length;
}
