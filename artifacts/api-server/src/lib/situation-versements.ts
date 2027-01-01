import { isCalendarDate } from "../../../../lib/convention-domain/src/suivi.ts";
import { PARTENAIRE_REGION, getDisplayPartnerName, isRegionalPartner, isValidAmount, isValidYear, toCents } from "../../../../lib/convention-domain/src/finances.ts";
import { isDeepStrictEqual } from "node:util";
import type { SituationVersementAnnuelle } from "@workspace/db";

export type PaymentSituationLine = Extract<SituationVersementAnnuelle, { partenaire: string }>;

export { PARTENAIRE_REGION, getDisplayPartnerName, isRegionalPartner };

export function getPaymentSituationValidationError(value: unknown, checkHistoryInTransaction = false): string | null {
  if (!Array.isArray(value) || value.length > 301) {
    return "La situation des versements doit contenir au maximum 301 lignes.";
  }
  for (const line of value) {
    if (typeof line !== "object" || line === null || Array.isArray(line)) {
      return "Chaque ligne de versement doit contenir une année, un partenaire et ses montants.";
    }
    const { annee, partenaire, montantVerse, tranches } = line;
    if (!isValidYear(annee)) {
      return "Les années de la situation des versements doivent être comprises entre 1900 et 2200.";
    }
    if (typeof partenaire !== "string" || !partenaire.trim() || partenaire !== partenaire.trim()) {
      return "Chaque ligne de versement doit désigner un partenaire.";
    }
    if (!isValidAmount(montantVerse)) {
      return "Le montant versé doit être en MAD, positif ou nul, avec deux décimales maximum.";
    }
    if (!Array.isArray(tranches) || tranches.length > 100) {
      return "Chaque année peut contenir au maximum 100 tranches de versement.";
    }
    let totalCentimes = 0;
    for (const tranche of tranches) {
      if (typeof tranche !== "object" || tranche === null || Array.isArray(tranche)) {
        return "Chaque tranche doit contenir un montant.";
      }
      const { montant, dateVersement } = tranche;
      if (!isValidAmount(montant) || montant <= 0) {
        return "Le montant de chaque tranche doit être supérieur à zéro, en MAD, avec deux décimales maximum.";
      }
      if (dateVersement !== undefined) {
        if (typeof dateVersement !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateVersement)) {
          return "La date de versement doit être une date réelle au format AAAA-MM-JJ.";
        }
        if (!isCalendarDate(dateVersement)) {
          return "La date de versement doit être une date réelle du calendrier.";
        }
      }
      totalCentimes += toCents(montant);
    }
    // Une création reste stricte. En modification, le verrou SQL protège la comparaison à l'historique.
    if (checkHistoryInTransaction && tranches.length === 0 && montantVerse > 0) continue;
    if (totalCentimes > 999999999999999 || Number((totalCentimes / 100).toFixed(2)) !== montantVerse) {
      return "Le total versé doit être égal à la somme des tranches de versement.";
    }
  }
  return null;
}

/** Keep unchanged historical rows, but reject new invalid partners and duplicate years. */
export function getPaymentSituationChangeError(
  payments: readonly PaymentSituationLine[],
  partners: readonly string[],
  history: readonly PaymentSituationLine[],
): string | null {
  // Comparer aussi les multiplicités pour protéger les anciens doublons.
  const undetailed = (rows: readonly PaymentSituationLine[]) => rows
    .filter(row => row.montantVerse > 0 && row.tranches.length === 0)
    .map(row => JSON.stringify([row.annee, getDisplayPartnerName(row.partenaire), row.montantVerse]))
    .sort();
  if (!isDeepStrictEqual(undetailed(history), undetailed(payments))) {
    return "Un versement historique sans détail doit être conservé à l’identique. Rechargez la fiche et vérifiez les montants.";
  }
  const allowedPartners = new Set([PARTENAIRE_REGION, ...partners.map(getDisplayPartnerName)]);
  const counts = new Map<string, number>();
  const keys = payments.map(({ annee, partenaire }) => {
    const key = `${annee}\u0000${getDisplayPartnerName(partenaire)}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    return key;
  });
  const historicalRows = [...history];

  for (const [index, payment] of payments.entries()) {
    const partner = getDisplayPartnerName(payment.partenaire);
    const duplicate = (counts.get(keys[index]!) ?? 0) > 1;
    if (allowedPartners.has(partner) && !duplicate) continue;

    const historicalIndex = historicalRows.findIndex(oldPayment =>
      isDeepStrictEqual(oldPayment, { ...payment, partenaire: partner }));
    if (historicalIndex !== -1) {
      historicalRows.splice(historicalIndex, 1);
      continue;
    }
    return duplicate
      ? "Un partenaire ne peut avoir qu'une ligne de versement par année."
      : `« ${partner} » ne figure pas parmi les partenaires de la convention. Rétablissez le partenaire ou affectez le versement à un partenaire de la fiche.`;
  }
  return null;
}
