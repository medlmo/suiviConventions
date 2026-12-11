import { Router, type IRouter } from "express";
import { and, asc, count, gte, isNotNull, isNull, lte, notInArray, or, sql } from "drizzle-orm";
import { db, conventionsTable } from "@workspace/db";
import {
  GetAgendaQueryParams,
  GetAgendaResponse,
  GetResumeAlertesResponse,
  ListAlertesQueryParams,
  ListAlertesResponse,
} from "@workspace/api-zod";
import { buildVisibleConventionConditions } from "../../lib/convention-access";
import {
  META_ALERTES,
  NIVEAUX_COMPTEURS,
  niveauAlerteSql,
  rangUrgenceSql,
  type NiveauAlerte,
} from "../../lib/alertes";
import { conventionColumns, toApiConvention } from "../../lib/conventions-mapper";
import { loadReferenceData } from "../../lib/reference-data";
import { assertValidApiResponse } from "./commun";
import { summarizeDashboardStatuses } from "../../lib/dashboard-status-summary";
import { dashboardStageSql } from "../../lib/dashboard-convention-filters";

const router: IRouter = Router();
const CLOSED_CONVENTION_STATUSES = ["Arrivée à terme", "Résiliée"];

function openConventionStatusCondition() {
  return or(
    isNull(conventionsTable.statutConvention),
    notInArray(conventionsTable.statutConvention, CLOSED_CONVENTION_STATUSES),
  );
}

const periodeVisaSql = sql<string>`CASE
  WHEN ${conventionsTable.dateVisa} IS NULL THEN 'sansDate'
  WHEN ${conventionsTable.dateVisa} < DATE '2021-01-01' THEN 'avant2021'
  WHEN ${conventionsTable.dateVisa} < DATE '2027-01-01' THEN 'de2021A2026'
  ELSE 'apres2026'
END`;

const periodeSessionSql = sql<string>`CASE
  WHEN ${conventionsTable.session} IS NULL THEN 'sansDate'
  WHEN ${conventionsTable.session} < DATE '2021-01-01' THEN 'avant2021'
  WHEN ${conventionsTable.session} < DATE '2027-01-01' THEN 'de2021A2026'
  ELSE 'apres2026'
END`;

router.get("/conventions/resume", async (req, res): Promise<void> => {
  const reference = await loadReferenceData();
  const visible = buildVisibleConventionConditions(req.user!, reference);
  const [repartition, [prochaine], jourCourant, synthesesParStatut] = await Promise.all([
    // Les compteurs reflètent tout le portefeuille, y compris les conventions
    // clôturées. Les priorités et l'agenda, eux, restent limités aux conventions ouvertes.
    db
      .select({ niveau: niveauAlerteSql, nombre: count() })
      .from(conventionsTable)
      .where(visible)
      .groupBy(niveauAlerteSql),
    db
      .select({ date: conventionsTable.prochaineEcheance })
      .from(conventionsTable)
      .where(and(
        visible,
        openConventionStatusCondition(),
        gte(conventionsTable.prochaineEcheance, sql`CURRENT_DATE`),
      ))
      .orderBy(asc(conventionsTable.prochaineEcheance))
      .limit(1),
    db.execute<{ valeur: string }>(sql`SELECT CURRENT_DATE::text AS valeur`),
    db
      .select({
        statut: conventionsTable.statutConvention,
        etape: dashboardStageSql,
        periodeVisa: periodeVisaSql,
        periodeSession: periodeSessionSql,
        nombre: count(),
        montantGlobal: sql<string>`coalesce(sum(${conventionsTable.enveloppeBudgetaire}), 0)`,
        contributionRegionTotale: sql<string>`coalesce(sum(${conventionsTable.contributionRegion}), 0)`,
      })
      .from(conventionsTable)
      .where(visible)
      .groupBy(conventionsTable.statutConvention, dashboardStageSql, periodeVisaSql, periodeSessionSql),
  ]);

  const { montants, parStatut, parDateVisa, parEtape } =
    summarizeDashboardStatuses(synthesesParStatut);

  const parNiveau = new Map<NiveauAlerte, number>(
    repartition.map((ligne) => [ligne.niveau, ligne.nombre]),
  );

  const compteurs = NIVEAUX_COMPTEURS.map((niveau) => ({
    niveau,
    libelle: META_ALERTES[niveau].libelle,
    couleur: META_ALERTES[niveau].couleur,
    nombre: parNiveau.get(niveau) ?? 0,
  }));

  // Le total inclut toutes les conventions et tous les niveaux d'alerte.
  const total = repartition.reduce((somme, ligne) => somme + ligne.nombre, 0);
  const aTraiter =
    (parNiveau.get("EN_RETARD") ?? 0) +
    (parNiveau.get("A_DECLENCHER") ?? 0) +
    (parNiveau.get("A_PREPARER") ?? 0);
  const sansEcheance =
    (parNiveau.get("A_SURVEILLER") ?? 0) + (parNiveau.get("A_QUALIFIER") ?? 0);

  res.json(
    assertValidApiResponse(GetResumeAlertesResponse, {
      total,
      montantGlobal: Number(montants.montantGlobal),
      contributionRegionTotale: Number(montants.contributionRegionTotale),
      parStatut,
      parEtape,
      // Nom conservé pour compatibilité avec le contrat API existant.
      parSession: parDateVisa,
      compteurs,
      aTraiter,
      sansEcheance,
      prochaineEcheanceDate: prochaine?.date ?? null,
      dateCalcul:
        jourCourant.rows[0]?.valeur ?? new Date().toISOString().slice(0, 10),
    }),
  );
});

router.get("/conventions/alertes", async (req, res): Promise<void> => {
  const query = ListAlertesQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: "Paramètres des alertes invalides." });
    return;
  }

  const { horizonJours = 60, limit = 50 } = query.data;
  const reference = await loadReferenceData();

  const lignes = await db
    .select(conventionColumns)
    .from(conventionsTable)
    .where(
      and(
        buildVisibleConventionConditions(req.user!, reference),
        openConventionStatusCondition(),
        isNotNull(conventionsTable.prochaineEcheance),
        lte(
          conventionsTable.prochaineEcheance,
          // Le cast est nécessaire : sans lui Postgres reçoit un paramètre de
          // type inconnu et ne sait pas quel opérateur « date + ? » appliquer.
          sql`CURRENT_DATE + ${horizonJours}::int`,
        ),
      ),
    )
    .orderBy(asc(rangUrgenceSql), asc(conventionsTable.prochaineEcheance))
    .limit(limit);

  res.json(assertValidApiResponse(ListAlertesResponse, lignes.map(toApiConvention)));
});

router.get("/conventions/agenda", async (req, res): Promise<void> => {
  const query = GetAgendaQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: "Paramètres de l’agenda invalides." });
    return;
  }

  const { mois = 6 } = query.data;
  const reference = await loadReferenceData();

  const lignes = await db
    .select(conventionColumns)
    .from(conventionsTable)
    .where(
      and(
        buildVisibleConventionConditions(req.user!, reference),
        openConventionStatusCondition(),
        gte(conventionsTable.prochaineEcheance, sql`CURRENT_DATE`),
        lte(
          conventionsTable.prochaineEcheance,
          sql`(CURRENT_DATE + make_interval(months => ${mois}::int))::date`,
        ),
      ),
    )
    .orderBy(asc(conventionsTable.prochaineEcheance));

  const formatMois = new Intl.DateTimeFormat("fr-FR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  const groupes = new Map<string, ReturnType<typeof toApiConvention>[]>();
  for (const ligne of lignes) {
    const echeance = ligne.prochaineEcheance;
    if (!echeance) continue;
    const cle = echeance.slice(0, 7);
    const groupe = groupes.get(cle);
    if (groupe) {
      groupe.push(toApiConvention(ligne));
    } else {
      groupes.set(cle, [toApiConvention(ligne)]);
    }
  }

  const agenda = [...groupes.entries()].map(([moisCle, conventions]) => ({
    mois: moisCle,
    libelle: formatMois.format(new Date(`${moisCle}-01T00:00:00Z`)),
    nombre: conventions.length,
    conventions,
  }));

  res.json(assertValidApiResponse(GetAgendaResponse, agenda));
});

export default router;
