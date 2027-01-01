import { Router, type IRouter } from "express";
import { and, eq, isNull } from "drizzle-orm";
import { conventionsTable, conventionAuditTable } from "@workspace/db";
import { UpdateConventionBody, UpdateConventionParams, UpdateConventionResponse } from "@workspace/api-zod";
import { isConventionAccessible, areAssignmentsValid, canEditConventions } from "../../lib/convention-access";
import { notifyConventionChange } from "../../lib/notifications";
import { conventionColumns, mapPaymentsToApi, toApiConvention, toConventionColumns } from "../../lib/conventions-mapper";
import { applyAddedDocumentColumns, applyDeadlineOnUpdate } from "../../lib/convention-write-helpers";
import { enqueueDetachedDocumentsForPurge } from "../../lib/convention-purge";
import { updateCommitteeDeadlineProof } from "../../lib/convention-deadline-proofs";
import { prepareDocumentHistory } from "../../lib/document-history";
import { getConventionDocuments } from "../../lib/document-history-mapper";
import { attachPendingDocuments, lockPendingUploads } from "../../lib/pending-document-uploads";
import { getFinancialPartnerValidationError } from "../../lib/suivi-financier";
import { getPaymentSituationChangeError } from "../../lib/situation-versements";
import { createPhysicalProgressRecord, supportsPhysicalProgress } from "../../lib/avancement-physique";
import { recordRequestFailure } from "../../lib/http-logging";
import { withConventionWrite } from "../../lib/convention-transaction";
import { verifyStoredDocument, createConventionSnapshot, assertValidApiResponse } from "./commun";
import {
  doesContributionExceedBudget,
  ERREUR_CONTRIBUTION,
  normalizeConventionPayload,
  areConventionReferencesValid,
  getTerritoryAssignmentError,
} from "./validation";

const router: IRouter = Router();

router.patch("/conventions/:id", async (req, res): Promise<void> => {
  if (!canEditConventions(req.user!)) {
    res.status(403).json({ error: "Ce rôle ne peut pas modifier les conventions." });
    return;
  }
  const params = UpdateConventionParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Identifiant de convention invalide." });
    return;
  }

  const normalizedPayload = normalizeConventionPayload(req.body, "modification");
  if (!normalizedPayload.ok) {
    res.status(400).json({ error: normalizedPayload.error });
    return;
  }

  const parsed = UpdateConventionBody.safeParse(normalizedPayload.value);
  if (!parsed.success) {
    recordRequestFailure(res, undefined, {
      event: "convention.update.rejected", operation: "convention.update",
      status: 400, errorCode: "SCHEMA_VALIDATION_FAILED",
    });
    res.status(400).json({ error: "Données de convention invalides." });
    return;
  }

  const valeurs = toConventionColumns(parsed.data);
  if ("nomConvention" in valeurs && !valeurs.nomConvention) {
    res.status(400).json({ error: "Le nom de la convention est obligatoire." });
    return;
  }

  const user = req.user!;
  const result = await withConventionWrite(async (tx, reference) => {
    const [current] = await tx.select().from(conventionsTable)
      .where(and(eq(conventionsTable.id, params.data.id), isNull(conventionsTable.deletedAt)))
      .for("update");
    if (!current || !isConventionAccessible(current, user, reference)) return { status: 404 as const };
    if (current.version !== parsed.data.version) return { status: 409 as const };
    const objetConventionFrFinale = Object.hasOwn(valeurs, "objetConventionFr")
      ? valeurs.objetConventionFr
      : current.objetConventionFr;
    if (typeof objetConventionFrFinale !== "string" || !objetConventionFrFinale.trim()) {
      return { status: 400 as const, error: "L'objet de la convention en français est obligatoire." };
    }
    if (Object.hasOwn(valeurs, "objetConventionFr")) {
      valeurs.objetConventionFr = objetConventionFrFinale.trim();
    }
    const sessionFinale = Object.hasOwn(valeurs, "session") ? valeurs.session : current.session;
    if (typeof sessionFinale !== "string" || !sessionFinale) {
      return { status: 400 as const, error: "La date de session est obligatoire." };
    }
    if (parsed.data.avancementPhysiqueAjoute) {
      const natureFinale = Object.hasOwn(valeurs, "nature") ? valeurs.nature : current.nature;
      if (!supportsPhysicalProgress(natureFinale)) {
        return { status: 400 as const, error: "L'avancement physique est réservé aux projets de nature Infrastructure ou Prestations." };
      }
      valeurs.avancementPhysiqueHistorique = [
        ...(current.avancementPhysiqueHistorique ?? []),
        createPhysicalProgressRecord(parsed.data.avancementPhysiqueAjoute, user.username),
      ];
    }

    const anciennesMo = current.maitrisesOuvrage ?? (current.maitriseOuvrage ? [current.maitriseOuvrage] : []);
    const anciennesMoDeleguees = current.maitrisesOuvrageDeleguees ??
      (current.maitriseOuvrageDeleguee ? [current.maitriseOuvrageDeleguee] : []);
    const anciensPartenaires = current.partenaires ?? [];
    const finalPartners = valeurs.partenaires ?? anciensPartenaires;
    const ancienInitiateur = current.initiateur;
    const erreurFinanciere = getFinancialPartnerValidationError(
      parsed.data.suiviFinancier ?? current.suiviFinancier,
      finalPartners,
    );
    if (erreurFinanciere) return { status: 400 as const, error: erreurFinanciere };
    if (valeurs.situationVersements !== undefined) {
      const paymentError = getPaymentSituationChangeError(
        valeurs.situationVersements,
        finalPartners,
        mapPaymentsToApi(current.situationVersements ?? []),
      );
      if (paymentError) return { status: 400 as const, error: paymentError };
    }
    const anciennesProvincesPrefectures = current.provincesPrefectures ?? [];
    const anciennesCommunes = current.communes ?? [];
    if (!areConventionReferencesValid(parsed.data, reference, {
      initiateur: ancienInitiateur,
      maitriseOuvrage: anciennesMo,
      maitriseOuvrageDeleguee: anciennesMoDeleguees,
      partenaires: anciensPartenaires,
      provincesPrefectures: anciennesProvincesPrefectures,
      communes: anciennesCommunes,
      porteurProjet: current.porteurProjet,
    })) {
      return { status: 400 as const, error: "L'initiateur, le porteur, les maîtrises d'ouvrage, les partenaires et les territoires doivent appartenir au référentiel adapté." };
    }
    const territoryError = getTerritoryAssignmentError(
      reference,
      valeurs.provincesPrefectures ?? anciennesProvincesPrefectures,
      valeurs.communes ?? anciennesCommunes,
      anciennesProvincesPrefectures,
      anciennesCommunes,
    );
    if (territoryError) return { status: 400 as const, error: territoryError };

    const pending = await lockPendingUploads(tx, user.id, parsed.data);
    const documents = await prepareDocumentHistory(
      current,
      parsed.data,
      verifyStoredDocument,
      objectPath => pending.has(objectPath),
    );
    if (!documents) return { status: 400 as const, error: "Ajout ou retrait de document invalide. Seuls les documents de cette fiche peuvent être retirés et les nouveaux fichiers doivent avoir été téléversés par votre compte et vérifiés." };
    valeurs.documents = documents;
    // Garder les anciens champs compatibles avec les exports et anciens clients.
    applyAddedDocumentColumns(valeurs, parsed.data.documentsAjoutes);
    // Ne pas ressusciter un document retiré via les anciennes colonnes scalaires.
    for (const [champ, type] of [["documentConvention", "convention"], ["pv", "pv"]] as const) {
      const cheminFinal = Object.hasOwn(valeurs, champ) ? valeurs[champ] : current[champ];
      if (typeof cheminFinal === "string" && parsed.data.documentsRetires?.includes(cheminFinal)) {
        valeurs[champ] = [...documents].reverse().find(document => document.type === type)?.objectPath ?? null;
      }
    }

    const enveloppeFinale = Object.hasOwn(parsed.data, "enveloppeBudgetaire")
      ? parsed.data.enveloppeBudgetaire : current.enveloppeBudgetaire;
    const contributionFinale = Object.hasOwn(parsed.data, "contributionRegion")
      ? parsed.data.contributionRegion : current.contributionRegion;
    if (doesContributionExceedBudget(enveloppeFinale, contributionFinale)) {
      return { status: 400 as const };
    }

    const rattachementFinal = (
      Object.hasOwn(valeurs, "rattachement") ? valeurs.rattachement : current.rattachement
    ) as string | null;
    const responsableFinal = (
      Object.hasOwn(valeurs, "responsableProjet") ? valeurs.responsableProjet : current.responsableProjet
    ) as string | null;
    if (
      (user.role === "admin" && ("rattachement" in valeurs || "responsableProjet" in valeurs) &&
        !areAssignmentsValid(rattachementFinal, responsableFinal, user, reference)) ||
      (user.role !== "admin" && !areAssignmentsValid(rattachementFinal, responsableFinal, user, reference))
    ) {
      return { status: 403 as const };
    }
    applyDeadlineOnUpdate(current, valeurs);
    const [updated] = await tx.update(conventionsTable)
      .set({ ...valeurs, version: current.version + 1, updatedAt: new Date() })
      .where(and(
        eq(conventionsTable.id, params.data.id),
        eq(conventionsTable.version, parsed.data.version),
        isNull(conventionsTable.deletedAt),
      ))
      .returning();
    if (!updated) return { status: 409 as const };
    await updateCommitteeDeadlineProof(tx, {
      conventionId: updated.id,
      previousCommitteeDate: current.dernierComite,
      committeeDate: updated.dernierComite,
      previousDeadline: current.prochaineEcheance,
    });
    await tx.insert(conventionAuditTable).values({
      conventionId: updated.id,
      action: "update",
      actorUsername: user.username,
      before: createConventionSnapshot(current),
      after: createConventionSnapshot(updated),
    });
    await notifyConventionChange(tx, user, current, updated, reference);
    await attachPendingDocuments(tx, documents, pending);
    const remainingDocumentPaths = new Set(getConventionDocuments(updated).map(document => document.objectPath));
    const detachedDocumentPaths = getConventionDocuments(current)
      .map(document => document.objectPath)
      .filter(objectPath => !remainingDocumentPaths.has(objectPath));
    await enqueueDetachedDocumentsForPurge(tx, detachedDocumentPaths);
    const [line] = await tx.select(conventionColumns).from(conventionsTable)
      .where(eq(conventionsTable.id, updated.id));
    return line ? { status: 200 as const, line } : { status: 404 as const };
  });
  if (result.status === 404) {
    res.status(404).json({ error: "Convention introuvable." });
    return;
  }
  if (result.status === 403) {
    res.status(403).json({ error: "Affectation non autorisée pour votre périmètre." });
    return;
  }
  if (result.status === 400) {
    res.status(400).json({ error: result.error ?? ERREUR_CONTRIBUTION });
    return;
  }
  if (result.status === 409) {
    res.status(409).json({ error: "La convention a été modifiée entre-temps. Rechargez-la avant de réessayer." });
    return;
  }
  res.json(assertValidApiResponse(UpdateConventionResponse, toApiConvention(result.line)));
});

export default router;
