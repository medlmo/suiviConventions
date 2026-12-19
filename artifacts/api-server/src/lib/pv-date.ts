import { isCalendarDate } from "../../../../lib/convention-domain/src/suivi.ts";
export type NormalizedCommitteeMinutesDate =
  | { ok: true; date: string | null }
  | { ok: false };

/** Accepte une date absente; normalise et vérifie strictement toute date fournie. */
export function normalizeCommitteeMinutesDate(value: unknown): NormalizedCommitteeMinutesDate {
  if (value === null || value === undefined || value === "") {
    return { ok: true, date: null };
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? { ok: false }
      : { ok: true, date: value.toISOString().slice(0, 10) };
  }

  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return { ok: false };
  }

  return isCalendarDate(value)
    ? { ok: true, date: value }
    : { ok: false };
}
