import { Router, type IRouter } from "express";
import {
  GetAdminDocumentStorageMetricsResponse,
  GetAdminMailReminderLogResponse,
  GetAdminOperationalErrorsQueryParams,
  GetAdminOperationalErrorsResponse,
} from "@workspace/api-zod";
import { adminRequired } from "../lib/auth";
import { getAdminMailReminderLog } from "../lib/committee-mail-dashboard";
import { getOperationalErrorPage } from "../lib/operational-error-journal";
import { getAdminDocumentStorageMetrics } from "../lib/document-storage-metrics";
import { assertValidApiResponse } from "./conventions/commun";
import { checkDatabaseReadiness, getOperationsSnapshot } from "../lib/operations-monitor";

const router: IRouter = Router();

router.get("/admin/operations", adminRequired, async (_req, res): Promise<void> => {
  await checkDatabaseReadiness();
  res.setHeader("Cache-Control", "no-store");
  res.json(getOperationsSnapshot());
});

router.get("/admin/operations/mail-reminders", adminRequired, async (_req, res): Promise<void> => {
  const log = await getAdminMailReminderLog();
  res.setHeader("Cache-Control", "no-store");
  res.json(assertValidApiResponse(GetAdminMailReminderLogResponse, log));
});

router.get("/admin/operations/document-storage", adminRequired, async (_req, res): Promise<void> => {
  const metrics = await getAdminDocumentStorageMetrics();
  res.setHeader("Cache-Control", "no-store");
  res.json(assertValidApiResponse(GetAdminDocumentStorageMetricsResponse, metrics));
});

router.get("/admin/operations/errors", adminRequired, async (req, res): Promise<void> => {
  const parsed = GetAdminOperationalErrorsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Les paramètres du journal des erreurs sont invalides." });
    return;
  }
  const page = await getOperationalErrorPage(parsed.data);
  res.setHeader("Cache-Control", "no-store");
  res.json(assertValidApiResponse(GetAdminOperationalErrorsResponse, page));
});

export default router;
