import type { SuiviFinancier } from "@workspace/api-client-react";

/** Brouillon éditable : une cellule vide signifie « non renseigné », jamais zéro. */
export type SuiviFinancierBrouillon = {
  annees: number[];
  lignes: { partenaire: string; montants: Record<string, string> }[];
};

export const MONTANT_REGEX = /^\d{1,13}([.,]\d{1,2})?$/;
export const MONTANT_MAX = 9999999999999.99;

export function parseMontant(valeur: string): number | null {
  const v = valeur.trim().replace(/\s/g, "");
  if (!v || !MONTANT_REGEX.test(v)) return null;
  const n = Number(v.replace(",", "."));
  // Même contrôle strict que le serveur : aucune tolérance sur les décimales.
  return Number.isFinite(n) && n >= 0 && n <= MONTANT_MAX && Number(n.toFixed(2)) === n ? n : null;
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
  return nombres.length ? nombres.reduce((total, n) => total + BigInt(Math.round(n * 100)), 0n) : null;
}
