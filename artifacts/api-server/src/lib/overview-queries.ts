import { and, eq, sql, type SQL } from "drizzle-orm";
import { db, conventionsTable } from "@workspace/db";
import type { OpenApiTypes } from "@workspace/api-zod";
import type { SessionUser } from "./auth";
import type { ReferenceData } from "./reference-data";
import { buildVisibleConventionConditions } from "./convention-access";
import { dashboardReferenceDateSql, dashboardStageSql } from "./dashboard-convention-filters";
import { niveauAlerteSql } from "./alertes";
import type { AssistantPlan } from "./assistant-plan";
import { buildConventionSearchPredicate } from "./conventions-mapper";
import {
  communeValuesSql, provinceValuesSql, territoryKeySql, communeByCode, provinceByCode,
} from "./overview-geography";

type OverviewFilters = OpenApiTypes.GetOverviewParams;
type QueryExecutor = Pick<typeof db, "execute">;
export function validTerritoryFilters(filters: OverviewFilters): boolean {
  const commune = filters.commune ? communeByCode.get(filters.commune) : undefined;
  return (!filters.commune || !!commune)
    && (!filters.province || provinceByCode.has(filters.province))
    && (!commune || !filters.province || commune.provinceCode === filters.province);
}

const geographyCtes = sql`
  geo(alias, code, province_code) AS (VALUES ${communeValuesSql}),
  provinces_geo(alias, code) AS (VALUES ${provinceValuesSql})`;

/**
 * Each filtered row is one convention. Territory expansion only happens AFTER
 * this set is established: never sum financial amounts after an unnest/join.
 */
function filteredCtes(user: SessionUser, reference: ReferenceData, filters: OverviewFilters, assistant?: AssistantPlan): SQL {
  const predicates: SQL[] = [];
  if (filters.commune) predicates.push(sql`EXISTS (
    SELECT 1 FROM unnest(${conventionsTable.communes}) AS cm(name)
    JOIN geo ON geo.alias = ${territoryKeySql(sql`cm.name`)}
    WHERE geo.code = ${filters.commune}
  )`);
  if (filters.province) predicates.push(sql`(
    EXISTS (SELECT 1 FROM unnest(${conventionsTable.provincesPrefectures}) AS pv(name)
      JOIN provinces_geo ON provinces_geo.alias = ${territoryKeySql(sql`pv.name`)}
      WHERE provinces_geo.code = ${filters.province})
    OR EXISTS (SELECT 1 FROM unnest(${conventionsTable.communes}) AS cm(name)
      JOIN geo ON geo.alias = ${territoryKeySql(sql`cm.name`)}
      WHERE geo.province_code = ${filters.province})
  )`);
  if (filters.annee !== undefined) {
    predicates.push(sql`${dashboardReferenceDateSql} >= ${`${filters.annee}-01-01`}::date
      AND ${dashboardReferenceDateSql} < ${`${filters.annee + 1}-01-01`}::date`);
  }
  if (filters.secteur) predicates.push(eq(conventionsTable.secteur, filters.secteur));
  if (filters.statut) predicates.push(eq(conventionsTable.statutConvention, filters.statut));
  if (filters.partenaire) predicates.push(sql`${filters.partenaire} = ANY(${conventionsTable.partenaires})`);
  if (assistant?.searchTerm) predicates.push(buildConventionSearchPredicate(assistant.searchTerm));
  if (assistant?.stage) predicates.push(sql`${dashboardStageSql} = ${assistant.stage}`);
  if (assistant?.alert) predicates.push(sql`${niveauAlerteSql} = ${assistant.alert}`);
  if (assistant?.fromYear) predicates.push(sql`${dashboardReferenceDateSql} >= ${`${assistant.fromYear}-01-01`}::date`);
  if (assistant?.toYear) predicates.push(sql`${dashboardReferenceDateSql} < ${`${assistant.toYear + 1}-01-01`}::date`);
  const visible = buildVisibleConventionConditions(user, reference, and(...predicates));
  const projectionAssistant = assistant
    ? sql`, ${conventionsTable.secteur} AS sector, ${conventionsTable.partenaires} AS partners,
          extract(year FROM ${dashboardReferenceDateSql})::integer AS reference_year`
    : sql``;
  return sql`WITH ${geographyCtes}, filtered AS MATERIALIZED (
    SELECT ${conventionsTable.id} AS id, ${conventionsTable.nomConvention} AS name,
      ${conventionsTable.objetConventionFr} AS object_fr, ${conventionsTable.statutConvention} AS status,
      ${conventionsTable.enveloppeBudgetaire} AS investment,
      ${conventionsTable.contributionRegion} AS regional_contribution,
      ${conventionsTable.communes} AS communes, ${conventionsTable.provincesPrefectures} AS provinces
      ${projectionAssistant}
    FROM ${conventionsTable} WHERE ${visible}
  )`;
}

type AssistantTotals = { nombre: number; budget: number; contribution: number };
type AssistantGroupRow = AssistantTotals & { label: string };
type AssistantResult = { total: AssistantTotals; groups: AssistantGroupRow[]; groupCount: number };

export async function queryAssistantSummary(
  user: SessionUser, reference: ReferenceData, filters: OverviewFilters, plan: AssistantPlan,
) {
  const groups = {
    province: sql`
      SELECT f.id, geo.province_code AS label FROM filtered f
      CROSS JOIN LATERAL unnest(f.communes) AS cm(name)
      JOIN geo ON geo.alias = ${territoryKeySql(sql`cm.name`)}
      UNION
      SELECT f.id, pg.code AS label FROM filtered f
      CROSS JOIN LATERAL unnest(f.provinces) AS pv(name)
      JOIN provinces_geo pg ON pg.alias = ${territoryKeySql(sql`pv.name`)}`,
    commune: sql`SELECT f.id, geo.code AS label FROM filtered f
      CROSS JOIN LATERAL unnest(f.communes) AS cm(name)
      JOIN geo ON geo.alias = ${territoryKeySql(sql`cm.name`)}
      ${filters.province ? sql`WHERE geo.province_code = ${filters.province}` : sql``}`,
    secteur: sql`SELECT f.id, f.sector AS label FROM filtered f`,
    partenaire: sql`SELECT f.id, pt.name AS label FROM filtered f
      CROSS JOIN LATERAL unnest(f.partners) AS pt(name)`,
    statut: sql`SELECT f.id, coalesce(nullif(btrim(f.status), ''), 'Non renseigné') AS label FROM filtered f`,
    annee: sql`SELECT f.id, f.reference_year::text AS label FROM filtered f`,
  };
  const selectedGroups = plan.group ? groups[plan.group] : sql`SELECT f.id, NULL::text AS label FROM filtered f WHERE FALSE`;
  const matchingGroup = plan.group === "province" ? filters.province
    : plan.group === "commune" ? filters.commune
      : plan.group === "partenaire" ? filters.partenaire : undefined;
  const order = plan.metric === "budget" ? sql`budget DESC, nombre DESC, label`
    : plan.metric === "contribution" ? sql`contribution DESC, nombre DESC, label`
      : sql`nombre DESC, label`;

  // Filter access and all sums before expanding convention-to-territory rows.
  return db.transaction(async tx => {
    await tx.execute(sql`SET LOCAL statement_timeout = '4s'`);
    const result = await tx.execute<{ payload: AssistantResult }>(sql`
      ${filteredCtes(user, reference, filters, plan)},
      associations AS (${selectedGroups}),
      grouped AS (
        SELECT members.label, count(*)::integer AS nombre,
          coalesce(sum(f.investment), 0) AS budget,
          coalesce(sum(f.regional_contribution), 0) AS contribution
        FROM (
          SELECT DISTINCT id, btrim(label) AS label FROM associations
          WHERE btrim(label) <> '' AND ${matchingGroup ? sql`label = ${matchingGroup}` : sql`TRUE`}
        ) members
        JOIN filtered f ON f.id = members.id
        GROUP BY members.label
      )
      SELECT json_build_object(
        'total', (SELECT json_build_object(
          'nombre', count(*), 'budget', coalesce(sum(investment), 0),
          'contribution', coalesce(sum(regional_contribution), 0)
        ) FROM filtered),
        'groups', (SELECT coalesce(json_agg(g ORDER BY ${order}), '[]') FROM (
          SELECT * FROM grouped ORDER BY ${order} LIMIT 12
        ) g),
        'groupCount', (SELECT count(*) FROM grouped)
      ) AS payload
    `);
    return result.rows[0]!.payload;
  }, { accessMode: "read only" });
}

export async function queryOverview(
  user: SessionUser, reference: ReferenceData, filters: OverviewFilters, executor: QueryExecutor = db,
) {
  const communeScope = and(
    filters.commune ? sql`geo.code = ${filters.commune}` : undefined,
    filters.province ? sql`geo.province_code = ${filters.province}` : undefined,
  ) ?? sql`TRUE`;
  const result = await executor.execute<{ payload: OpenApiTypes.Overview }>(sql`
    ${filteredCtes(user, reference, filters)},
    all_coverage AS MATERIALIZED (
      SELECT DISTINCT f.id, COALESCE(geo.code, 'unknown:' ||
        coalesce(nullif(${territoryKeySql(sql`cm.name`)}, ''), lower(btrim(cm.name)))) AS code,
        geo.province_code, geo.code IS NOT NULL AS known
      FROM filtered f CROSS JOIN LATERAL unnest(f.communes) AS cm(name)
      LEFT JOIN geo ON geo.alias = ${territoryKeySql(sql`cm.name`)}
      WHERE btrim(cm.name) <> ''
    ),
    province_sizes AS (
      SELECT province_code, count(DISTINCT code) AS commune_count
      FROM geo
      GROUP BY province_code
    ),
    transversal AS (
      SELECT c.id, c.province_code
      FROM all_coverage c
      JOIN province_sizes p USING (province_code)
      WHERE c.known
      GROUP BY c.id, c.province_code, p.commune_count
      HAVING count(DISTINCT c.code) = p.commune_count
    ),
    coverage AS MATERIALIZED (
      SELECT * FROM all_coverage geo WHERE ${communeScope}
    ),
    province_coverage AS (
      SELECT id, province_code AS code FROM coverage WHERE known
      UNION
      SELECT f.id, pg.code FROM filtered f
        CROSS JOIN LATERAL unnest(f.provinces) AS pv(name)
        JOIN provinces_geo pg ON pg.alias = ${territoryKeySql(sql`pv.name`)}
      WHERE ${filters.province ? sql`pg.code = ${filters.province}` : sql`TRUE`}
        AND ${filters.commune ? sql`EXISTS (SELECT 1 FROM coverage c WHERE c.id = f.id AND c.province_code = pg.code)` : sql`TRUE`}
    )
    SELECT json_build_object(
      'nombreConventions', (SELECT count(*) FROM filtered),
      'investissementGlobal', (SELECT coalesce(sum(investment), 0) FROM filtered),
      'contributionRegion', (SELECT coalesce(sum(regional_contribution), 0) FROM filtered),
      'communesBeneficiaires', (SELECT count(DISTINCT code) FROM coverage),
      'communesSansContour', (SELECT count(DISTINCT code) FROM all_coverage WHERE NOT known),
      'conventionsSansCommune', (SELECT count(*) FROM filtered f
        WHERE NOT EXISTS (SELECT 1 FROM unnest(f.communes) cm(name) WHERE btrim(cm.name) <> '')),
      'communes', (SELECT coalesce(json_agg(x ORDER BY x.code), '[]') FROM
        (SELECT c.code, count(DISTINCT c.id)::integer AS "nombreConventions",
          count(DISTINCT t.id)::integer AS "nombreTransversales"
         FROM coverage c LEFT JOIN transversal t ON t.id = c.id AND t.province_code = c.province_code
         WHERE c.known GROUP BY c.code) x),
      'provinces', (SELECT coalesce(json_agg(x ORDER BY x.code), '[]') FROM
        (SELECT code, count(DISTINCT id)::integer AS "nombreConventions" FROM province_coverage GROUP BY code) x)
    ) AS payload
  `);
  return result.rows[0]!.payload;
}

export async function queryOverviewConventions(
  user: SessionUser, reference: ReferenceData, filters: OverviewFilters, page: number, executor: QueryExecutor = db,
) {
  const result = await executor.execute<{ payload: OpenApiTypes.OverviewConventionPage }>(sql`
    ${filteredCtes(user, reference, filters)}
    SELECT json_build_object(
      'total', (SELECT count(*) FROM filtered), 'page', ${page}::integer, 'pageSize', 20,
      'conventions', (SELECT coalesce(json_agg(x ORDER BY x.id), '[]') FROM (
        SELECT id, name AS "nomConvention", object_fr AS "objetConventionFr", status AS "statutConvention"
        FROM filtered ORDER BY id LIMIT 20 OFFSET ${(page - 1) * 20}
      ) x)
    ) AS payload
  `);
  return result.rows[0]!.payload;
}

export async function queryOverviewOptions(user: SessionUser, reference: ReferenceData, executor: QueryExecutor = db) {
  const visible = buildVisibleConventionConditions(user, reference);
  const result = await executor.execute<{ payload: OpenApiTypes.OverviewOptions }>(sql`
    WITH visible AS MATERIALIZED (
      SELECT extract(year FROM ${dashboardReferenceDateSql})::integer AS year,
        ${conventionsTable.secteur} AS sector, ${conventionsTable.statutConvention} AS status,
        ${conventionsTable.partenaires} AS partners
      FROM ${conventionsTable} WHERE ${visible}
    )
    SELECT json_build_object(
      'annees', (SELECT coalesce(json_agg(year ORDER BY year DESC), '[]')
        FROM (SELECT DISTINCT year FROM visible WHERE year IS NOT NULL) x),
      'secteurs', (SELECT coalesce(json_agg(sector ORDER BY sector), '[]')
        FROM (SELECT DISTINCT sector FROM visible WHERE btrim(sector) <> '') x),
      'statuts', (SELECT coalesce(json_agg(status ORDER BY status), '[]')
        FROM (SELECT DISTINCT status FROM visible WHERE btrim(status) <> '') x),
      'partenaires', (SELECT coalesce(json_agg(partner ORDER BY partner), '[]')
        FROM (SELECT DISTINCT unnest(partners) AS partner FROM visible) x WHERE btrim(partner) <> '')
    ) AS payload
  `);
  return result.rows[0]!.payload;
}
