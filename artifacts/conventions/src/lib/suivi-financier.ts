import { isValidAmount, MONTANT_MAX, toBigCents } from "../../../../lib/convention-domain/src/finances.ts";
import type { SuiviFinancier } from "@workspace/api-client-react";

/** Brouillon éditable : une cellule vide signifie « non renseigné », jamais zéro. */
export type SuiviFinancierBrouillon = {
  annees: number[];
  lignes: { partenaire: string; montants: Record<string, string> }[];
};

export const MONTANT_REGEX = /^\d{1,13}([.,]\d{1,2})?$/;
export { MONTANT_MAX };

// Une seule valeur. Les séparateurs de milliers ne sont admis que par groupes de trois.
export function normaliserSaisieMontant(valeur: string): string {
  if (!/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[.,]\d*)?$/.test(valeur)) return valeur;
  return valeur.replace(/[ \u00a0\u202f]/g, "").replace(",", ".");
}

export function parseMontant(valeur: string): number | null {
  const v = normaliserSaisieMontant(valeur);
  if (!v || !MONTANT_REGEX.test(v)) return null;
  const n = Number(v.replace(",", "."));
  return isValidAmount(n) ? n : null;
}

export function versBrouillon(suivi?: SuiviFinancier | null): SuiviFinancierBrouillon {
  return {
    annees: [...(suivi?.annees ?? [])].sort((a, b) => a - b),
    lignes: (suivi?.lignes ?? []).map((ligne) => ({
      partenaire: ligne.partenaire,
      montants: Object.fromEntries(ligne.contributions.map((c) => [String(c.annee), String(c.montant)])),
    })),
  };
}

export function versApi(brouillon: SuiviFinancierBrouillon): SuiviFinancier {
  const annees = [...brouillon.annees].sort((a, b) => a - b);
  return {
    annees,
    lignes: brouillon.lignes.map((ligne) => ({
      partenaire: ligne.partenaire,
      contributions: annees.flatMap((annee) => {
        const n = parseMontant(ligne.montants[String(annee)] ?? "");
        return n === null ? [] : [{ annee, montant: n }];
      }),
    })),
  };
}

export function somme(valeurs: string[]): bigint | null {
  const nombres = valeurs.map(parseMontant).filter((n): n is number => n !== null);
  return nombres.length ? nombres.reduce((total, n) => total + toBigCents(n), 0n) : null;
}
