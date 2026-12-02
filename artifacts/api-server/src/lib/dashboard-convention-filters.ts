import { sql } from "drizzle-orm";
import { conventionsTable } from "@workspace/db";

// Same normalization and stage classification for dashboard counts and drill-down.
const normalizedStatus = sql`translate(
  replace(lower(btrim(coalesce(${conventionsTable.statutConvention}, ''))), '’', ''''),
  'àâäáãåéèêëíìîïóòôöõúùûüçÿñ',
  'aaaaaaeeeeiiiiooooouuuucyn'
)`;

export const dashboardStageSql = sql<string>`CASE
  WHEN ${normalizedStatus} = 'en cours de visa' THEN 'enCoursDeVisa'
  WHEN ${normalizedStatus} = 'en cours de signature' THEN 'enCoursDeSignature'
  WHEN ${normalizedStatus} = 'approuvee par le conseil' THEN 'autres'
  ELSE 'visees'
END`;

export const dashboardReferenceDateSql = sql`CASE
  WHEN ${dashboardStageSql} IN ('enCoursDeVisa', 'enCoursDeSignature')
    THEN ${conventionsTable.session}
  ELSE ${conventionsTable.dateVisa}
END`;
