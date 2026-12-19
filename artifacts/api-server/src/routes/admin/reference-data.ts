import { Router, type IRouter } from "express";
import { eq, sql } from "drizzle-orm";
import {
  db,
  directionsTable,
  divisionsTable,
  maitrisesOuvrageTable,
  servicesDgsTable,
  servicesTable,
  secteursTable,
} from "@workspace/db";
import { adminRequired } from "../../lib/auth";
import { initializeReferenceData, loadReferenceData } from "../../lib/reference-data";
import { postgresErrorCode } from "../../lib/database-errors";
import { isReferenceDataKind, renameReferenceDataEntry } from "../../lib/reference-data-rename";
import { isCommuneName, isProvinceOrPrefecture } from "../conventions/validation";
import {
  CreateReferenceDataEntryBody,
  CreateReferenceDataEntryResponse,
  GetReferenceDataResponse,
  RenameReferenceDataEntryBody,
  RenameReferenceDataEntryResponse,
} from "@workspace/api-zod";

const router: IRouter = Router();

router.get("/reference-data", async (_req, res): Promise<void> => {
  res.json(GetReferenceDataResponse.parse(await loadReferenceData()));
});

router.post("/admin/reference-data/:kind", adminRequired, async (req, res): Promise<void> => {
  const params = CreateReferenceDataEntryBody.safeParse(req.body);
  const kind = Array.isArray(req.params.kind) ? req.params.kind[0] : req.params.kind;
  if (
    !params.success ||
    Object.keys(req.body as Record<string, unknown>).some((key) => !["nom", "parentId"].includes(key)) ||
    typeof kind !== "string" ||
    !isReferenceDataKind(kind)
  ) {
    res.status(400).json({
      error: params.success ? "Type de référentiel invalide." : "Données de référentiel invalides.",
    });
    return;
  }
  const { nom: brut, parentId } = params.data;
  const nom = brut.trim();
  if (!nom || nom.length > 255) {
    res.status(400).json({ error: "Le nom doit contenir entre 1 et 255 caractères." });
    return;
  }
  if ((kind === "divisions" || kind === "services") !== (parentId !== undefined)) {
    res.status(400).json({ error: "Un parentId est requis uniquement pour les divisions et services." });
    return;
  }

  await initializeReferenceData();
  try {
    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(741024, 1)`);
      if (kind === "directions") {
        await tx.insert(directionsTable).values({ nom });
      } else if (kind === "divisions") {
        const [parent] = await tx.select({ id: directionsTable.id }).from(directionsTable)
          .where(eq(directionsTable.id, parentId!));
        if (!parent) return "bad-parent" as const;
        await tx.insert(divisionsTable).values({ directionId: parent.id, nom });
      } else if (kind === "services") {
        const [parent] = await tx.select({ id: divisionsTable.id }).from(divisionsTable)
          .where(eq(divisionsTable.id, parentId!));
        if (!parent) return "bad-parent" as const;
        await tx.insert(servicesTable).values({ divisionId: parent.id, nom });
      } else if (kind === "services-dgs") {
        await tx.insert(servicesDgsTable).values({ nom });
      } else if (kind === "maitrises-ouvrage") {
        await tx.insert(maitrisesOuvrageTable).values({ nom });
      } else {
        await tx.insert(secteursTable).values({ nom });
      }
      return "created" as const;
    });
    if (result === "bad-parent") {
      res.status(400).json({ error: "Parent introuvable ou de type incompatible." });
      return;
    }
    res.json(CreateReferenceDataEntryResponse.parse(await loadReferenceData()));
  } catch (error) {
    if (postgresErrorCode(error) === "23505") {
      res.status(409).json({ error: "Une entrée portant ce nom existe déjà dans cette catégorie." });
      return;
    }
    throw error;
  }
});

router.patch("/admin/reference-data/:kind/:id", adminRequired, async (req, res): Promise<void> => {
  const params = RenameReferenceDataEntryBody.safeParse(req.body);
  const kind = Array.isArray(req.params.kind) ? req.params.kind[0] : req.params.kind;
  const id = idFrom(req.params.id);
  const body = typeof req.body === "object" && req.body !== null
    ? req.body as Record<string, unknown>
    : {};
  const keys = Object.keys(body);
  const associationOnly = keys.length === 1 && keys[0] === "provincePrefectureId";
  if (
    !params.success ||
    (!associationOnly && (keys.length !== 1 || keys[0] !== "nom")) ||
    !id ||
    typeof kind !== "string" ||
    !isReferenceDataKind(kind) ||
    (associationOnly && kind !== "maitrises-ouvrage")
  ) {
    res.status(400).json({ error: "Paramètres de référentiel invalides." });
    return;
  }

  await initializeReferenceData();
  try {
    if (associationOnly) {
      const provincePrefectureId = params.data.provincePrefectureId;
      const outcome = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(741024, 1)`);
        const [commune] = await tx.select().from(maitrisesOuvrageTable)
          .where(eq(maitrisesOuvrageTable.id, id)).for("update");
        if (!commune || !isCommuneName(commune.nom)) return "invalid-commune" as const;
        if (provincePrefectureId !== null) {
          if (provincePrefectureId === undefined || provincePrefectureId === id) return "invalid-parent" as const;
          const [parent] = await tx.select().from(maitrisesOuvrageTable)
            .where(eq(maitrisesOuvrageTable.id, provincePrefectureId));
          if (!parent || !isProvinceOrPrefecture(parent.nom)) return "invalid-parent" as const;
        }
        await tx.update(maitrisesOuvrageTable)
          .set({ provincePrefectureId })
          .where(eq(maitrisesOuvrageTable.id, id));
        return "updated" as const;
      });
      if (outcome === "invalid-commune") {
        res.status(400).json({ error: "Seules les communes peuvent recevoir un rattachement territorial." });
        return;
      }
      if (outcome === "invalid-parent") {
        res.status(400).json({ error: "La province ou préfecture sélectionnée est invalide." });
        return;
      }
      res.json(RenameReferenceDataEntryResponse.parse(await loadReferenceData()));
      return;
    }

    const nom = params.data.nom?.trim() ?? "";
    if (!nom || nom.length > 255) {
      res.status(400).json({ error: "Le nom doit contenir entre 1 et 255 caractères." });
      return;
    }
    const outcome = await renameReferenceDataEntry(kind, id, nom);
    if (!outcome) {
      res.status(404).json({ error: "Entrée de référentiel introuvable." });
      return;
    }
    res.json(RenameReferenceDataEntryResponse.parse(await loadReferenceData()));
  } catch (error) {
    if (postgresErrorCode(error) === "23505") {
      res.status(409).json({ error: "Une entrée portant ce nom existe déjà dans cette catégorie." });
      return;
    }
    throw error;
  }
});

function idFrom(raw: string | string[] | undefined): number | undefined {
  const number = Number(Array.isArray(raw) ? raw[0] : raw);
  return Number.isSafeInteger(number) && number > 0 ? number : undefined;
}

export default router;
