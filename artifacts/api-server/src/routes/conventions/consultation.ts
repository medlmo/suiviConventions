import { Router, type IRouter, type RequestHandler } from "express";
import { and, asc, between, count, desc, eq, isNotNull, sql } from "drizzle-orm";
import type { AnyPgColumn, PgSelect } from "drizzle-orm/pg-core";
import { db, conventionsTable } from "@workspace/db";
import {
  GetConventionParams,
  GetConventionResponse,
  GetOptionsFiltresResponse,
  ListConventionsResponse,
  ListConventionRowsResponse,
} from "@workspace/api-zod";
import { buildVisibleConventionConditions } from "../../lib/convention-access";
import {
  conventionColumns,
  conventionRowColumns,
  toApiConvention,
  toApiConventionRow,
} from "../../lib/conventions-mapper";
import { loadReferenceData } from "../../lib/reference-data";
import { assertValidApiResponse } from "./commun";
import { buildConventionFilters, buildConventionSort, filtresConventionsQuery } from "./requetes";

// Routers distincts pour conserver l'ordre des URL fixes avant /:id.
export const conventionListRouter: IRouter = Router();
export const conventionFilterOptionsRouter: IRouter = Router();
export const conventionDetailRouter: IRouter = Router();

conventionListRouter.get("/conventions", listConventions(false));
conventionListRouter.get("/conventions/liste", listConventions(true));

function listConventions(compact: boolean): RequestHandler {
  return async (req, res): Promise<void> => {
    const partenaires = req.query.partenaires;
    const query = filtresConventionsQuery.safeParse({
      ...req.query,
      partenaires:
        partenaires === undefined ? undefined : Array.isArray(partenaires) ? partenaires : [partenaires],
    });
    if (!query.success) {
      res.status(400).json({ error: "Paramètres de recherche invalides." });
      return;
    }
    if ((query.data.dateSession || query.data.anneeSession) && req.user!.role !== "chef_service") {
      res.status(403).json({ error: "Le filtre par session est réservé aux chefs de service." });
      return;
    }

    const { page = 1, pageSize = 25, tri = "urgence", ordre = "asc", ...filtres } = query.data;
    const reference = await loadReferenceData();
    const where = buildVisibleConventionConditions(req.user!, reference, buildConventionFilters(filtres));

    const paginate = <T extends PgSelect>(query: T) =>
      query
        .where(where)
        // Même départage que l’export pour les ex æquo entre deux pages.
        .orderBy(...buildConventionSort(tri, ordre), asc(conventionsTable.id))
        .limit(pageSize)
        .offset((page - 1) * pageSize);

    const [items, [total]] = await Promise.all([
      compact
        ? paginate(db.select(conventionRowColumns).from(conventionsTable).$dynamic()).then((rows) =>
            rows.map(toApiConventionRow),
          )
        : paginate(db.select(conventionColumns).from(conventionsTable).$dynamic()).then((rows) =>
            rows.map(toApiConvention),
          ),
      db.select({ valeur: count() }).from(conventionsTable).where(where),
    ]);

    const nombreTotal = total?.valeur ?? 0;
    const result = {
      items,
      total: nombreTotal,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(nombreTotal / pageSize)),
    };
    res.json(
      compact
        ? assertValidApiResponse(ListConventionRowsResponse, result)
        : assertValidApiResponse(ListConventionsResponse, result),
    );
  };
}

conventionFilterOptionsRouter.get("/conventions/options-filtres", async (req, res): Promise<void> => {
  const user = req.user!;
  const reference = await loadReferenceData();
  const where = buildVisibleConventionConditions(user, reference);
  async function valeursDistinctes(colonne: AnyPgColumn) {
    const lignes = await db
      .selectDistinct({ valeur: colonne })
      .from(conventionsTable)
      .where(and(where, isNotNull(colonne), sql`btrim(${colonne}) <> ''`))
      .orderBy(asc(colonne));
    return lignes
      .map((ligne) => ligne.valeur as string | null)
      .filter((valeur): valeur is string => valeur !== null);
  }

  const [
    rattachements,
    responsables,
    statuts,
    naturesProjet,
    naturesFonds,
    competences,
    decisions,
    lignesPartenaires,
    lignesSessions,
  ] = await Promise.all([
    valeursDistinctes(conventionsTable.rattachement),
    valeursDistinctes(conventionsTable.responsableProjet),
    valeursDistinctes(conventionsTable.statutConvention),
    valeursDistinctes(conventionsTable.nature),
    valeursDistinctes(conventionsTable.natureFonds),
    valeursDistinctes(conventionsTable.competence),
    valeursDistinctes(conventionsTable.decision),
    db.select({ valeurs: conventionsTable.partenaires }).from(conventionsTable).where(where),
    user.role === "chef_service"
      ? db
          .selectDistinct({ date: conventionsTable.session })
          .from(conventionsTable)
          .where(and(where, between(conventionsTable.session, "0001-01-01", "9999-12-31")))
          .orderBy(desc(conventionsTable.session))
      : undefined,
  ]);
  const partenaires = [
    ...new Set(lignesPartenaires.flatMap((ligne) => ligne.valeurs ?? []).filter((nom) => nom.trim() !== "")),
  ].sort((a, b) => a.localeCompare(b, "fr"));

  res.json(
    assertValidApiResponse(GetOptionsFiltresResponse, {
      rattachements,
      responsables,
      statuts,
      naturesProjet,
      naturesFonds,
      competences,
      decisions,
      partenaires,
      sessions: lignesSessions?.map((ligne) => ligne.date).filter((date): date is string => date !== null),
    }),
  );
});

conventionDetailRouter.get("/conventions/:id", async (req, res): Promise<void> => {
  const params = GetConventionParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Identifiant de convention invalide." });
    return;
  }

  const reference = await loadReferenceData();
  const [ligne] = await db
    .select(conventionColumns)
    .from(conventionsTable)
    .where(and(eq(conventionsTable.id, params.data.id), buildVisibleConventionConditions(req.user!, reference)));

  if (!ligne) {
    res.status(404).json({ error: "Convention introuvable." });
    return;
  }

  res.json(assertValidApiResponse(GetConventionResponse, toApiConvention(ligne)));
});
