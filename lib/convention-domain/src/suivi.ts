export const COMMENTAIRE_MAX = 2000;

export function supportsPhysicalProgress(nature: unknown): boolean {
  return typeof nature === "string" &&
    ["infrastructure", "prestation", "prestations"].includes(nature.trim().toLowerCase());
}

export function isProgressRate(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 &&
    value <= 100 && Number(value.toFixed(2)) === value;
}

export function isCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
