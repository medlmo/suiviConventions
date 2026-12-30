// Explicit spelling crosswalk, not fuzzy matching: HCP/reference labels and OSM
// sometimes differ. Never silently assign an unrecognised commune to a neighbour.
export const spellingAliases = new Map(Object.entries({
  aqesri: "aqsri",
  inzegane: "inezgane",
  imiimqourn: "imimqourn",
  idaougoumar: "idaougougmar",
  tagmoute: "tagmout",
  tassoussfi: "tassousfi",
  sidiabdallahousaid: "sidiabdellahousaid",
  tigougua: "tigouga",
}));

export function territoryKey(name: string): string {
  return name.trim().normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/^(?:commune|province|prefecture)(?:\s+(?:de\b|d['’]))?\s*/, "")
    .replace(/[^a-z0-9]/g, "");
}

export function canonicalTerritoryKey(name: string): string {
  const key = territoryKey(name);
  if (key === "inzeganeaitmelloul") return "inezganeaitmelloul";
  return spellingAliases.get(key) ?? key;
}
