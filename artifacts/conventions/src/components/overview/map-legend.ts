export type MapMode = "repartition" | "couverture";
export type Territory = { kind: "commune" | "province"; code: string; name: string };

const SCALE = ["#f3e7d3", "#e7c48f", "#d39a4f", "#b8732a", "#7f4b17"];
export const NONE = "#e9ecef";
export const COVERED = "hsl(215 60% 35%)";

export function colorFor(count: number, max: number) {
  if (count <= 0) return NONE;
  if (max <= 1) return SCALE[2];
  const idx = Math.min(SCALE.length - 1, Math.floor((count / max) * SCALE.length - 1e-9));
  return SCALE[Math.max(0, idx)];
}

export function legendBins(max: number): { color: string; label: string }[] {
  if (max <= 0) return [];
  if (max <= 1) return [{ color: SCALE[2], label: "1" }];
  const out: { color: string; label: string }[] = [];
  for (let i = 0; i < SCALE.length; i++) {
    const lo = Math.floor((i * max) / SCALE.length) + 1;
    const hi = Math.floor(((i + 1) * max) / SCALE.length);
    if (lo > hi) continue;
    out.push({ color: SCALE[i], label: lo === hi ? `${lo}` : `${lo}–${hi}` });
  }
  return out;
}
