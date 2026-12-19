import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { initializeReferenceData, loadReferenceDataFrom, type ReferenceData } from "./reference-data";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

// Les écritures indépendantes partagent le verrou. Les purges et les
// renommages conservent l’exclusivité. La fiche reste protégée par FOR UPDATE
// et sa version, les nouveaux dépôts sont verrouillés par ordre de chemin.
// Lire les valeurs une seule fois, dans la transaction qui les utilise.
export async function withConventionWrite<Result>(
  write: (tx: Transaction, reference: ReferenceData) => Promise<Result>,
): Promise<Result> {
  await initializeReferenceData();
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock_shared(741024, 1)`);
    return write(tx, await loadReferenceDataFrom(tx));
  });
}
