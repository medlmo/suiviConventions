import { Router, type IRouter, type Request, type Response } from "express";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { finished, pipeline } from "node:stream/promises";
import { asc, inArray, sql } from "drizzle-orm";
import { db, conventionsTable, type SuiviFinancier } from "@workspace/db";
import {
  ExportConventionsExcelBody,
  GetConventionExportColumnsResponse,
  ListConventionsQueryParams,
} from "@workspace/api-zod";
import { buildVisibleConventionConditions } from "../../lib/convention-access";
import { conventionColumns, toApiConvention } from "../../lib/conventions-mapper";
import {
  EXPORT_MAX_ROWS, ExportExcelError, generateConventionsExcel, conventionExportColumns,
} from "../../lib/conventions-excel";
import { recordRequestFailure } from "../../lib/http-logging";
import { loadReferenceData } from "../../lib/reference-data";
import { buildConventionFilters, buildConventionSort } from "./requetes";
import { assertValidApiResponse } from "./commun";

const router: IRouter = Router();
const BATCH_SIZE = 50;
// Plafond par instance, non par utilisateur : un autre compte ne le contourne pas.
let exportEnCours = false;

// Ne pas charger les historiques/JSON qui ne figurent dans aucune colonne Excel.
const projectionExport = {
  ...conventionColumns,
  documents: sql<[]>`'[]'::jsonb`,
  suiviFinancier: sql<SuiviFinancier>`'{"annees":[],"lignes":[]}'::jsonb`,
  situationVersements: sql<[]>`'[]'::jsonb`,
  avancementPhysiqueHistorique: sql<[]>`'[]'::jsonb`,
};

router.get("/conventions/export/columns", (_req, res): void => {
  res.json(assertValidApiResponse(GetConventionExportColumnsResponse, conventionExportColumns));
});

/** Conserve l'ancien GET ; le POST évite les URL trop longues pour les sélections. */
async function exportConventions(req: Request, res: Response): Promise<void> {
  const body = req.method === "POST"
    ? ExportConventionsExcelBody.strict().safeParse(req.body)
    : undefined;
  if (body && !body.success) {
    res.status(400).json({ error: "Paramètres d'export invalides." });
    return;
  }
  const options = body?.success ? body.data : undefined;
  if (options && (
    new Set(options.columns).size !== options.columns.length ||
    (options.scope === "selected" && !options.ids?.length) ||
    (options.scope === "filtered" && options.ids !== undefined) ||
    (options.ids && new Set(options.ids).size !== options.ids.length)
  )) {
    res.status(400).json({ error: "Choisissez des colonnes sans doublon et une sélection valide." });
    return;
  }
  const selectedIds = options?.scope === "selected" ? options.ids : undefined;
  const partenaires = req.query.partenaires;
  const query = ListConventionsQueryParams.safeParse(options ? options.filters ?? {} : {
    ...req.query,
    partenaires: partenaires === undefined ? undefined : Array.isArray(partenaires) ? partenaires : [partenaires],
  });
  if (!query.success) {
    res.status(400).json({ error: "Paramètres de recherche invalides." });
    return;
  }
  if (exportEnCours) {
    res.setHeader("Retry-After", "5");
    res.status(429).json({ error: "Un export est déjà en cours. Réessayez dans quelques instants." });
    return;
  }
  exportEnCours = true;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new ExportExcelError("L'export a dépassé le délai autorisé. Précisez les filtres.", 408)), 120_000);
  timeout.unref();
  const disconnect = () => { if (!res.writableFinished) controller.abort(); };
  res.on("close", disconnect);
  let directory: string | undefined;
  try {
    const { tri = "urgence", ordre = "asc", ...filtres } = query.data;
    const reference = await loadReferenceData();
    const where = buildVisibleConventionConditions(req.user!, reference,
      selectedIds ? inArray(conventionsTable.id, selectedIds) : buildConventionFilters(filtres));
    directory = await mkdtemp(join(tmpdir(), "conventions-export-"));
    const path = join(directory, "conventions.xlsx");
    // L'instantané empêche doublons/omissions lors d'éditions pendant l'export.
    await db.transaction(async tx => {
      await tx.execute(sql`SET LOCAL statement_timeout = '15s'`);
      const ids = await tx.select({ id: conventionsTable.id }).from(conventionsTable)
        .where(where).limit(EXPORT_MAX_ROWS + 1);
      if (ids.length > EXPORT_MAX_ROWS) {
        throw new ExportExcelError("L'export est limité à 5 000 conventions. Précisez les filtres puis réessayez.");
      }
      if (selectedIds && ids.length !== selectedIds.length) {
        // Ne pas révéler si un identifiant inexploitable existe hors périmètre.
        throw new ExportExcelError("Certains dossiers sélectionnés ne sont plus disponibles. Actualisez la liste et refaites votre sélection.", 409);
      }
      async function* chargerLots() {
        for (let offset = 0; offset < ids.length; offset += BATCH_SIZE) {
          controller.signal.throwIfAborted();
          const lot = await tx.select(projectionExport).from(conventionsTable).where(where)
            .orderBy(...buildConventionSort(tri, ordre), asc(conventionsTable.id))
            .limit(BATCH_SIZE).offset(offset);
          yield lot.map(toApiConvention);
        }
      }
      const output = createWriteStream(path, { mode: 0o600 });
      // Un échec avant la création du WorkbookWriter doit aussi fermer le fichier.
      let diskError: Error | undefined;
      output.on("error", error => { diskError = error; });
      try {
        await generateConventionsExcel(chargerLots, output, controller.signal, options?.columns);
        if (diskError) throw diskError;
      } finally {
        output.destroy();
        await finished(output).catch(() => {});
      }
    }, { isolationLevel: "repeatable read", accessMode: "read only" });
    controller.signal.throwIfAborted();
    const fichier = await stat(path);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="conventions-${new Date().toISOString().slice(0, 10)}.xlsx"`);
    res.setHeader("Content-Length", fichier.size);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    // Le fichier est temporaire : aucun buffer contenant le classeur complet.
    await pipeline(createReadStream(path), res, { signal: controller.signal });
  } catch (error) {
    if (res.destroyed) return;
    const cause = controller.signal.aborted ? controller.signal.reason : error;
    const status = cause instanceof ExportExcelError ? cause.status : 500;
    recordRequestFailure(res, cause, {
      event: "document.generate.failed", operation: "document.generate", status,
      errorCode: status === 500 ? "INTERNAL_ERROR" : "REQUEST_REJECTED",
    });
    if (res.headersSent) res.destroy();
    else {
      res.removeHeader("Content-Length");
      res.removeHeader("Content-Disposition");
      res.removeHeader("Content-Type");
      res.status(status).json({
        error: cause instanceof ExportExcelError ? cause.message : "L'export n'a pas pu être généré. Réessayez.",
      });
    }
  } finally {
    clearTimeout(timeout);
    res.removeListener("close", disconnect);
    if (directory) {
      await rm(directory, { recursive: true, force: true }).catch(error => {
        req.log.warn({ event: "conventions.export.cleanup.failed", errorType: error instanceof Error ? error.name : "Unknown" }, "Export temporary file cleanup failed");
      });
    }
    exportEnCours = false;
  }
}

router.get("/conventions/export", exportConventions);
router.post("/conventions/export", exportConventions);

export default router;
