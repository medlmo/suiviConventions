import { eq, sql } from "drizzle-orm";
import { db, conventionDeadlineProofsTable } from "@workspace/db";

type ProofExecutor = Pick<typeof db, "delete" | "insert">;

export async function updateCommitteeDeadlineProof(
  tx: ProofExecutor,
  input: {
    conventionId: number;
    previousCommitteeDate: string | null;
    committeeDate: string | null;
    previousDeadline: string | null;
  },
): Promise<void> {
  if (input.previousCommitteeDate === input.committeeDate) return;

  if (!input.committeeDate) {
    await tx.delete(conventionDeadlineProofsTable)
      .where(eq(conventionDeadlineProofsTable.conventionId, input.conventionId));
    return;
  }

  await tx.insert(conventionDeadlineProofsTable)
    .values({
      conventionId: input.conventionId,
      committeeDate: input.committeeDate,
      metDeadline: input.previousDeadline !== null && input.committeeDate <= input.previousDeadline,
    })
    .onConflictDoUpdate({
      target: conventionDeadlineProofsTable.conventionId,
      set: {
        committeeDate: input.committeeDate,
        metDeadline: input.previousDeadline !== null && input.committeeDate <= input.previousDeadline,
      },
    });
}

/** Backfill current evidence before expiring the detailed audit snapshots. */
export async function backfillCommitteeDeadlineProofs(): Promise<void> {
  await db.execute(sql`
    INSERT INTO convention_deadline_proofs AS proof
      (convention_id, committee_date, met_deadline)
    SELECT
      convention.id,
      convention.dernier_comite,
      CASE
        WHEN audit.before->>'prochaineEcheance' ~ '^\\d{4}-\\d{2}-\\d{2}$'
          AND audit.after->>'dernierComite' ~ '^\\d{4}-\\d{2}-\\d{2}$'
        THEN audit.after->>'dernierComite' <= audit.before->>'prochaineEcheance'
        ELSE FALSE
      END
    FROM conventions AS convention
    JOIN LATERAL (
      SELECT audit_row."before", audit_row."after"
      FROM convention_audit AS audit_row
      WHERE audit_row.convention_id = convention.id
        AND audit_row.action = 'update'
        AND audit_row."after"->>'dernierComite' = convention.dernier_comite::text
        AND audit_row."after"->>'dernierComite'
          IS DISTINCT FROM audit_row."before"->>'dernierComite'
      ORDER BY audit_row.created_at DESC, audit_row.id DESC
      LIMIT 1
    ) AS audit ON TRUE
    WHERE convention.dernier_comite IS NOT NULL
    ON CONFLICT (convention_id) DO UPDATE
      SET committee_date = EXCLUDED.committee_date,
          met_deadline = EXCLUDED.met_deadline
      WHERE proof.committee_date IS DISTINCT FROM EXCLUDED.committee_date
        OR proof.met_deadline IS DISTINCT FROM EXCLUDED.met_deadline
  `);
}
