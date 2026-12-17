import { and, asc, between, desc, eq, sql, type SQL } from "drizzle-orm";
import { conventionsTable } from "@workspace/db";
import { ListConventionsQueryParams } from "@workspace/api-zod";
import { z } from "zod";
import { niveauAlerteSql, rangUrgenceSql } from "../../lib/alertes";
import { buildConventionSearchPredicate } from "../../lib/conventions-mapper";
import { dashboardStageSql, dashboardReferenceDateSql } from "../../lib/dashboard-convention-filters";

export const filtresConventionsQuery = ListConventionsQueryParams.extend({
  dateSession: z.iso.date().refine(date => !date.startsWith("0000")).optional(),
});

interface FiltresListe {
  q?: string;
  alerte?: string;
  statutConvention?: string;
  etape?: string;
  periode?: string;
  dateSession?: string;
  anneeSession?: string;
  rattachement?: string;
  partenaires?: string[];
  responsableProjet?: string;
  nature?: string;
  competence?: string;
  natureFonds?: string;
  decision?: string;
}

export function buildConventionFilters(filtres: FiltresListe): SQL | undefined {
  const conditions: SQL[] = [];

  if (filtres.q && filtres.q.trim() !== "") {
    conditions.push(buildConventionSearchPredicate(filtres.q));
  }

  if (filtres.alerte) {
    conditions.push(sql`${niveauAlerteSql} = ${filtres.alerte}`);
  }
  if (filtres.statutConvention) {
    conditions.push(eq(conventionsTable.statutConvention, filtres.statutConvention));
  }
  if (filtres.etape) {
    if (filtres.etape === "ensemble") {
      conditions.push(sql`${dashboardStageSql} IN ('visees', 'enCoursDeVisa', 'enCoursDeSignature')`);
    } else {
      conditions.push(sql`${dashboardStageSql} = ${filtres.etape}`);
    }
  }
  if (filtres.periode === "avant2021") {
    conditions.push(sql`${dashboardReferenceDateSql} < DATE '2021-01-01'`);
  } else if (filtres.periode === "de2021A2026") {
    conditions.push(sql`${dashboardReferenceDateSql} >= DATE '2021-01-01' AND ${dashboardReferenceDateSql} < DATE '2027-01-01'`);
  }
  if (filtres.dateSession) {
    conditions.push(eq(conventionsTable.session, filtres.dateSession));
  }
  if (filtres.anneeSession) {
    conditions.push(between(conventionsTable.session, `${filtres.anneeSession}-01-01`, `${filtres.anneeSession}-12-31`));
  }
  if (filtres.rattachement) {
    conditions.push(eq(conventionsTable.rattachement, filtres.rattachement));
  }
  if (filtres.partenaires?.length) {
    const valeurs = sql.join(filtres.partenaires.map((partenaire) => sql`${partenaire}`), sql`, `);
    conditions.push(sql`${conventionsTable.partenaires} && ARRAY[${valeurs}]::text[]`);
  }
  if (filtres.responsableProjet) {
    conditions.push(eq(conventionsTable.responsableProjet, filtres.responsableProjet));
  }
  if (filtres.nature) {
    conditions.push(eq(conventionsTable.nature, filtres.nature));
  }
  if (filtres.competence) {
    conditions.push(eq(conventionsTable.competence, filtres.competence));
  }
  if (filtres.natureFonds) {
    conditions.push(eq(conventionsTable.natureFonds, filtres.natureFonds));
  }
  if (filtres.decision) {
    conditions.push(eq(conventionsTable.decision, filtres.decision));
  }

  return conditions.length > 0 ? and(...conditions) : undefined;
}

export function buildConventionSort(tri: string, ordre: string): SQL[] {
  const sens = ordre === "desc" ? desc : asc;

  switch (tri) {
    case "nomConvention":
      return [sens(conventionsTable.nomConvention)];
    case "prochaineEcheance":
      return [
        sql`${conventionsTable.prochaineEcheance} IS NULL`,
        sens(conventionsTable.prochaineEcheance),
      ];
    case "dernierComite":
      return [
        sql`${conventionsTable.dernierComite} IS NULL`,
        sens(conventionsTable.dernierComite),
      ];
    case "responsableProjet":
      return [
        sql`${conventionsTable.responsableProjet} IS NULL`,
        sens(conventionsTable.responsableProjet),
      ];
    case "statutConvention":
      return [
        sql`${conventionsTable.statutConvention} IS NULL`,
        sens(conventionsTable.statutConvention),
      ];
    case "urgence":
    default:
      // Les échéances dépassées les plus anciennes en tête, puis les plus proches.
      return ordre === "desc"
        ? [desc(rangUrgenceSql), desc(conventionsTable.prochaineEcheance)]
        : [asc(rangUrgenceSql), asc(conventionsTable.prochaineEcheance)];
  }
}
