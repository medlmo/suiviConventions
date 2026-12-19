import type { SituationVersementAnnuelleInput } from "@workspace/api-client-react";
import { parseMontant } from "./suivi-financier";
import { dateCalendaireValide } from "./avancement-physique";

export type VersementBrouillon = {
  annee: number;
  partenaire: string;
  tranches: { montant: string; dateVersement: string }[];
};

export type VersementApi = {
  annee: number;
  partenaire: string;
  montantVerse: number;
  tranches: { montant: number; dateVersement?: string | Date }[];
};

export const VERSEMENTS_MAX_LIGNES = 301;
export const PARTENAIRE_REGION = "Région Souss Massa";
export const nomPartenaireNormalise = (partenaire: string) =>
  partenaire === "Région Souss-Massa" ? PARTENAIRE_REGION : partenaire;

export function versBrouillonVersements(values?: VersementApi[] | null): VersementBrouillon[] {
  return [...(values ?? [])]
    .sort((a, b) => a.annee - b.annee || a.partenaire.localeCompare(b.partenaire, "fr"))
    .map((v) => {
      const historique = v as typeof v & { dateDernierVersement?: string | Date | null };
      const tranches = "tranches" in v && Array.isArray(v.tranches)
        ? v.tranches.map((t) => ({
            montant: String(t.montant),
            dateVersement: t.dateVersement instanceof Date
              ? t.dateVersement.toISOString().slice(0, 10)
              : t.dateVersement ?? "",
          }))
        : historique.montantVerse > 0
          ? [{
              montant: String(historique.montantVerse),
              dateVersement: historique.dateDernierVersement instanceof Date
                ? historique.dateDernierVersement.toISOString().slice(0, 10)
                : historique.dateDernierVersement ?? "",
            }]
          : [];
      return {
        annee: v.annee,
        partenaire: nomPartenaireNormalise(v.partenaire || PARTENAIRE_REGION),
        tranches,
      };
    });
}

/** À n'appeler qu'après validation par erreursVersements. */
export function versApiVersements(draft: VersementBrouillon[]): SituationVersementAnnuelleInput[] {
  return [...draft].sort((a, b) => a.annee - b.annee || a.partenaire.localeCompare(b.partenaire, "fr")).map((v) => {
    const tranches = v.tranches.map((t) => ({
      montant: parseMontant(t.montant) ?? 0,
      ...(t.dateVersement.trim() ? { dateVersement: t.dateVersement } : {}),
    }));
    return {
      annee: v.annee,
      partenaire: v.partenaire,
      montantVerse: totalVerse(v),
      tranches,
    };
  });
}

export function erreursVersements(draft: VersementBrouillon[]): string[] {
  const erreurs: string[] = [];
  if (draft.length > VERSEMENTS_MAX_LIGNES) erreurs.push(`Situation des versements : ${VERSEMENTS_MAX_LIGNES} lignes au maximum.`);
  for (const v of draft) {
    const a = v.annee;
    if (!Number.isInteger(a) || a < 1900 || a > 2200) erreurs.push(`Versements : année ${a} hors de l'intervalle 1900–2200.`);
    if (!v.partenaire.trim()) erreurs.push(`Versements ${a} : choisissez un partenaire.`);
    if (v.tranches.length > 100) erreurs.push(`Versements ${a} : 100 tranches au maximum.`);
    v.tranches.forEach((t, index) => {
      const tranche = index + 1;
      const montant = t.montant.trim() === "" ? undefined : parseMontant(t.montant);
      if (montant === undefined) erreurs.push(`Versements ${a}, tranche ${tranche} : montant obligatoire.`);
      else if (montant === null || montant <= 0) erreurs.push(`Versements ${a}, tranche ${tranche} : montant invalide ou nul (0 à 9 999 999 999 999,99 MAD, 2 décimales max).`);
      const date = t.dateVersement.trim();
      if (date && !dateCalendaireValide(date)) erreurs.push(`Versements ${a}, tranche ${tranche} : date de versement invalide (AAAA-MM-JJ).`);
    });
    const montantVerse = totalVerse(v);
    if (montantVerse > 9999999999999.99) erreurs.push(`Versements ${a} : le total versé dépasse la limite autorisée.`);
  }
  return erreurs;
}

type Taux = { valeur: number } | { indisponible: string };
export function totalVerse(v: VersementBrouillon): number {
  const centimes = v.tranches.reduce((total, tranche) => {
    const montant = parseMontant(tranche.montant);
    return total + (montant === null ? 0 : Math.round(montant * 100));
  }, 0);
  return centimes / 100;
}

export function contributionPartenaire(
  ligne: VersementBrouillon,
  contributionsPartenaires: { partenaire: string; montants: Record<string, string> }[],
  contributionRegion?: number | string | null,
): number | null {
  if (ligne.partenaire === PARTENAIRE_REGION) {
    if (typeof contributionRegion === "number") return Number.isFinite(contributionRegion) ? contributionRegion : null;
    return typeof contributionRegion === "string" ? parseMontant(contributionRegion) : null;
  }
  const montant = contributionsPartenaires
    .find((p) => p.partenaire === ligne.partenaire)
    ?.montants[String(ligne.annee)];
  return typeof montant === "string" ? parseMontant(montant) : null;
}

export function calculTaux(total: number, contribution: number | null): Taux {
  if (contribution === null) return { indisponible: "Contribution du partenaire non renseignée pour cette année." };
  if (contribution === 0) return { indisponible: "Contribution du partenaire nulle : division par zéro impossible." };
  // Calcul en centimes pour éviter les erreurs d'arrondi flottant.
  return { valeur: (Math.round(total * 100) / Math.round(contribution * 100)) * 100 };
}
