// Le décodage des champs et les messages d’erreur restent propres à chaque interface.
export const MONTANT_MAX = 9999999999999.99;
export const PARTENAIRE_REGION = "Région Souss Massa";

export function isRegionalPartner(partner: string): boolean {
  return partner === PARTENAIRE_REGION || partner === "Région Souss-Massa";
}

export function getDisplayPartnerName(partner: string): string {
  return isRegionalPartner(partner) ? PARTENAIRE_REGION : partner;
}

export function isValidYear(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1900 && value <= 2200;
}

export function isValidAmount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 &&
    value <= MONTANT_MAX && Number(value.toFixed(2)) === value;
}

export function doesContributionExceedBudget(
  enveloppe: number | string | null | undefined,
  contribution: number | string | null | undefined,
): boolean {
  return enveloppe != null && contribution != null && Number(contribution) > Number(enveloppe);
}

// Arrondir chaque tranche séparément avant de l’additionner.
export function toCents(amount: number): number {
  return Math.round(amount * 100);
}

export function totalPaid<T>(items: readonly T[], amount: (item: T) => number): number {
  return items.reduce((sum, item) => sum + toCents(amount(item)), 0) / 100;
}

// Les cumuls de plusieurs années peuvent dépasser la précision entière de Number.
export function toBigCents(amount: number): bigint {
  return BigInt(toCents(amount));
}

// Les appelants traitent les contributions absentes ou nulles avant le calcul.
// Ne pas plafonner le pourcentage et laisser l’arrondi d’affichage à la vue.
export function paymentRate(totalCents: number | bigint, contributionCents: number | bigint): number {
  return (Number(totalCents) / Number(contributionCents)) * 100;
}
