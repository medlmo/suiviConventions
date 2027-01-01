import { getDisplayPartnerName, PARTENAIRE_REGION, isValidYear, MONTANT_MAX, totalPaid, toCents, paymentRate } from "../../../../lib/convention-domain/src/finances.ts";
import type { SituationVersementAnnuelleInput } from "@workspace/api-client-react";
import { parseMontant } from "./suivi-financier";
import { dateCalendaireValide } from "./avancement-physique";

export type VersementBrouillon = {
  annee: number;
  partenaire: string;
  montantHistorique?: number;
  tranches: { montant: string; dateVersement: string }[];
};

export type VersementApi = {
  annee: number;
  partenaire: string;
  montantVerse: number;
  tranches: { montant: number; dateVersement?: string | Date }[];
};

export const VERSEMENTS_MAX_LIGNES = 301;
export { PARTENAIRE_REGION, getDisplayPartnerName as nomPartenaireNormalise };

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
        ...(tranches.length === 0 && v.montantVerse > 0 ? { montantHistorique: v.montantVerse } : {}),
        partenaire: getDisplayPartnerName(v.partenaire || PARTENAIRE_REGION),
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
    if (!isValidYear(a)) erreurs.push(`Versements : année ${a} hors de l'intervalle 1900–2200.`);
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
    if (montantVerse > MONTANT_MAX) erreurs.push(`Versements ${a} : le total versé dépasse la limite autorisée.`);
  }
  return erreurs;
}

type Taux = { valeur: number } | { indisponible: string };
export function totalVerse(v: VersementBrouillon): number {
  if (!v.tranches.length && v.montantHistorique !== undefined) return v.montantHistorique;
  return totalPaid(v.tranches, tranche => parseMontant(tranche.montant) ?? 0);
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
  return { valeur: paymentRate(toCents(total), toCents(contribution)) };
}
