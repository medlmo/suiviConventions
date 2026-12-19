import type { AvancementPhysiqueEntree } from "@workspace/api-client-react";

export type BrouillonAvancement = { dateConstat: string; taux: string; commentaire: string };

export const COMMENTAIRE_MAX = 2000;

export function natureAvancementEligible(nature: string | null | undefined): boolean {
  const n = (nature ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  return n === "infrastructure" || n === "prestation" || n === "prestations";
}

export function dateCalendaireValide(valeur: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valeur);
  if (!m) return false;
  const [a, mo, j] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(a, mo - 1, j));
  return d.getUTCFullYear() === a && d.getUTCMonth() === mo - 1 && d.getUTCDate() === j;
}

/** Retourne le taux numérique si valide (0..100, 2 décimales max), sinon null. */
export function parseTaux(brut: string): number | null {
  const s = brut.trim().replace(",", ".");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
}

export function trierConstats(historique: AvancementPhysiqueEntree[]): AvancementPhysiqueEntree[] {
  return [...historique].sort((a, b) =>
    a.dateConstat !== b.dateConstat
      ? (a.dateConstat < b.dateConstat ? 1 : -1)
      : (Date.parse(b.enregistreLe) || 0) - (Date.parse(a.enregistreLe) || 0));
}
