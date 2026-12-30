import { spellingAliases, territoryKey } from "./territory-names.ts";
export { territoryKey } from "./territory-names.ts";
import { sql, type SQL } from "drizzle-orm";
import localGeography from "../data/souss-massa.geojson.json";
import { GetOverviewGeographyResponse } from "@workspace/api-zod";

/** Local ODbL dataset; validated once rather than on every large response. */
export const overviewGeography = GetOverviewGeographyResponse.parse(localGeography);

/** Equivalent normalisation in PostgreSQL, without needing the unaccent extension. */
export function territoryKeySql(expression: SQL): SQL {
  return sql`regexp_replace(
    regexp_replace(
      translate(lower(btrim(${expression})),
        'àâäáãåéèêëíìîïóòôöõúùûüçÿñ', 'aaaaaaeeeeiiiiooooouuuucyn'),
      '^(commune|province|prefecture)([[:space:]]+(de\\y|d[''’]))?[[:space:]]*', ''),
    '[^a-z0-9]', '', 'g')`;
}

export const communeByCode = new Map(overviewGeography.features.map(f => [f.properties.code, f.properties]));
export const provinceByCode = new Map(overviewGeography.features.map(f => [
  f.properties.provinceCode, { code: f.properties.provinceCode, name: f.properties.provinceName },
]));

const communeAliases = new Map(overviewGeography.features.map(f => [territoryKey(f.properties.name), f.properties]));
for (const [alias, canonical] of spellingAliases) {
  const commune = communeAliases.get(canonical);
  if (!commune) throw new Error(`Invalid geography crosswalk: ${canonical}`);
  communeAliases.set(alias, commune);
}
const provinceAliases = new Map([...provinceByCode.values()].map(p => [territoryKey(p.name), p.code]));
// Same explicit inversion used by the HCP reference-data mapping.
const inezgane = [...provinceByCode.values()].find(p => territoryKey(p.name).startsWith("inezgane"));
if (inezgane) provinceAliases.set("inzeganeaitmelloul", inezgane.code);

export const communeValuesSql = sql.join([...communeAliases].map(([alias, p]) =>
  sql`(${alias}, ${p.code}, ${p.provinceCode})`), sql`, `);
export const provinceValuesSql = sql.join([...provinceAliases].map(([alias, code]) =>
  sql`(${alias}, ${code})`), sql`, `);
