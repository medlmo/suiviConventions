import { Router, type IRouter } from "express";
import {
  GetOverviewQueryParams, GetOverviewResponse, GetOverviewOptionsResponse,
  GetOverviewConventionsQueryParams, GetOverviewConventionsResponse,
} from "@workspace/api-zod";
import { overviewGeography } from "../lib/overview-geography";
import { loadReferenceData } from "../lib/reference-data";
import {
  queryOverview, queryOverviewConventions, queryOverviewOptions, validTerritoryFilters,
} from "../lib/overview-queries";
import { assertValidApiResponse } from "./conventions/commun";

const router: IRouter = Router();

router.use("/overview", (req, res, next): void => {
  if (req.user?.role === "admin" || req.user?.role === "directeur" || req.user?.role === "directeur_general_services") {
    next();
    return;
  }
  res.status(req.user ? 403 : 401).json({ error: "Accès réservé aux administrateurs, aux directeurs et au DGS." });
});

router.get("/overview/geography", (_req, res): void => {
  res.json(overviewGeography);
});

router.get("/overview/options", async (req, res): Promise<void> => {
  const reference = await loadReferenceData();
  res.json(assertValidApiResponse(GetOverviewOptionsResponse, await queryOverviewOptions(req.user!, reference)));
});

router.get("/overview/conventions", async (req, res): Promise<void> => {
  const parsed = GetOverviewConventionsQueryParams.safeParse(req.query);
  if (!parsed.success || !validTerritoryFilters(parsed.data)) {
    res.status(400).json({ error: "Filtres cartographiques invalides ou territoires incompatibles." });
    return;
  }
  const reference = await loadReferenceData();
  res.json(assertValidApiResponse(GetOverviewConventionsResponse,
    await queryOverviewConventions(req.user!, reference, parsed.data, parsed.data.page ?? 1)));
});

router.get("/overview", async (req, res): Promise<void> => {
  const parsed = GetOverviewQueryParams.safeParse(req.query);
  if (!parsed.success || !validTerritoryFilters(parsed.data)) {
    res.status(400).json({ error: "Filtres cartographiques invalides ou territoires incompatibles." });
    return;
  }
  const reference = await loadReferenceData();
  res.json(assertValidApiResponse(GetOverviewResponse, await queryOverview(req.user!, reference, parsed.data)));
});

export default router;
