import { supportsPhysicalProgress, isProgressRate, isCalendarDate, COMMENTAIRE_MAX } from "../../../../lib/convention-domain/src/suivi.ts";
import type { AvancementPhysiqueEntree } from "@workspace/api-client-react";

export type BrouillonAvancement = { dateConstat: string; taux: string; commentaire: string };

export { COMMENTAIRE_MAX, supportsPhysicalProgress as natureAvancementEligible, isCalendarDate as dateCalendaireValide };

/** Retourne le taux numérique si valide (0..100, 2 décimales max), sinon null. */
export function parseTaux(brut: string): number | null {
  const s = brut.trim().replace(",", ".");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  return isProgressRate(n) ? n : null;
}

export function trierConstats(historique: AvancementPhysiqueEntree[]): AvancementPhysiqueEntree[] {
  return [...historique].sort((a, b) =>
    a.dateConstat !== b.dateConstat
      ? (a.dateConstat < b.dateConstat ? 1 : -1)
      : (Date.parse(b.enregistreLe) || 0) - (Date.parse(a.enregistreLe) || 0));
}
