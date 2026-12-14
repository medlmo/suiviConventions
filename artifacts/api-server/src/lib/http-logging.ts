import type { Request, Response } from "express";
import pinoHttp, { startTime } from "pino-http";
import { logger } from "./logger";
import { safeErrorFields } from "./error-logging";
import { recordHttpRequest } from "./operations-monitor";
import { recordOperationalError } from "./operational-error-journal";
import type { DocumentRejectionReason } from "./document-security-errors";

type RequestEvent =
  | "api.request.failed" | "api.request.rejected" | "document.security.blocked"
  | "convention.create.rejected" | "convention.update.rejected"
  | "document.generate.failed" | "document.download.failed"
  | "document.upload.prepare.failed" | "document.upload.complete.failed";
type Operation =
  | "http.request" | "document.security" | "convention.create"
  | "convention.update" | "document.generate" | "document.download"
  | "document.upload.prepare" | "document.upload.complete";
type ErrorCode =
  | "INTERNAL_ERROR" | "REQUEST_REJECTED" | "SCHEMA_VALIDATION_FAILED"
  | "DOCUMENT_REJECTED" | "DOCUMENT_CHECK_UNAVAILABLE";

interface RequestOutcome {
  event: RequestEvent;
  operation: Operation;
  status: number;
  errorCode: ErrorCode;
  errorType?: string;
  reasonCode?: DocumentRejectionReason;
  databaseCode?: string;
  systemCode?: string;
}

// Keep diagnostic metadata off business responses. Emit it once, at finish/close.
const outcomes = new WeakMap<Response, RequestOutcome>();

export function recordRequestFailure(
  res: Response,
  error: unknown,
  context: Pick<RequestOutcome, "event" | "operation" | "status" | "errorCode"> &
    Partial<Pick<RequestOutcome, "reasonCode">>,
): void {
  // A more specific route-level context must survive the global handler.
  if (!outcomes.has(res)) {
    outcomes.set(res, { ...(error === undefined ? {} : safeErrorFields(error)), ...context });
  }
}

function isHealthCheck(req: Request): boolean {
  return req.method === "GET" && ["/api/healthz", "/api/readyz"].includes(
    (req.originalUrl ?? "").split("?")[0],
  );
}

function statusFor(res: Response): number {
  return outcomes.get(res)?.status ?? res.statusCode;
}

function routeFor(req: Request): string {
  // Only the declared route template; never raw identifiers, document paths or query parameters.
  return typeof req.route?.path === "string" ? req.route.path : "unmatched";
}

function requestIdForJournal(requestId: unknown): string | null {
  if (typeof requestId !== "string" && typeof requestId !== "number") return null;
  const value = String(requestId);
  return /^[A-Za-z0-9._:-]{1,128}$/.test(value) ? value : null;
}

function completionFields(req: Request, res: Response, durationMs: number, error?: Error) {
  const context = outcomes.get(res);
  const { status: failureStatus, ...diagnostics } = context ?? {};
  const status = statusFor(res);
  const interrupted = !res.writableFinished;
  const route = routeFor(req);
  const errorContext: Partial<ReturnType<typeof safeErrorFields>> =
    context ? diagnostics : error ? safeErrorFields(error) : {};
  if (status >= 400) {
    recordOperationalError({
      requestId: requestIdForJournal(req.id),
      method: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"].includes(req.method)
        ? req.method : "OTHER",
      route,
      status,
      event: context?.event ?? (status >= 500 ? "http.request.failed" : "http.request.rejected"),
      operation: context?.operation ?? "http.request",
      errorCode: context?.errorCode ?? (status >= 500 ? "INTERNAL_ERROR" : "REQUEST_REJECTED"),
      reasonCode: context?.reasonCode ?? null,
      errorType: typeof errorContext.errorType === "string" ? errorContext.errorType : null,
      databaseCode: typeof errorContext.databaseCode === "string" ? errorContext.databaseCode : null,
      databaseRelation: typeof errorContext.databaseRelation === "string" ? errorContext.databaseRelation : null,
      systemCode: typeof errorContext.systemCode === "string" ? errorContext.systemCode : null,
      durationMs: Number.isFinite(durationMs) ? Math.max(0, Math.round(durationMs)) : null,
    });
  }
  recordHttpRequest({ route, status: res.statusCode, durationMs });
  return {
    event: context?.event ?? (interrupted ? "http.request.interrupted"
      : status >= 500 ? "http.request.failed"
      : status >= 400 ? "http.request.rejected" : "http.request.completed"),
    operation: context?.operation ?? "http.request",
    requestId: req.id,
    method: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"].includes(req.method)
      ? req.method : "OTHER",
    route,
    status: res.statusCode,
    ...(failureStatus !== undefined && failureStatus !== res.statusCode ? { failureStatus } : {}),
    durationMs,
    slow: durationMs >= 2000,
    interrupted,
    ...(context ? diagnostics : error ? safeErrorFields(error) : {}),
    ...(!context && status >= 400
      ? { errorCode: status >= 500 ? "INTERNAL_ERROR" : "REQUEST_REJECTED" } : {}),
  };
}

export const httpLogging = pinoHttp<Request, Response>({
  logger,
  // No raw request/response objects or automatic Error stack/message in completion logs.
  quietReqLogger: true,
  quietResLogger: true,
  customLogLevel(req, res, error) {
    const status = statusFor(res);
    // Suppress only successful probes; failed probes remain visible.
    if (isHealthCheck(req) && status < 400 && res.writableFinished && !error) return "silent";
    if (status >= 500) return "error";
    if (error || !res.writableFinished || status === 429 || status === 423) return "warn";
    if (Date.now() - res[startTime] >= 2000) return "warn";
    // Expected validation/auth/not-found refusals are not server incidents.
    return "info";
  },
  customSuccessObject(req, res, value) {
    return completionFields(req, res, value.responseTime);
  },
  customErrorObject(req, res, error, value) {
    return completionFields(req, res, value.responseTime, error);
  },
  customSuccessMessage: () => "HTTP request completed",
  customErrorMessage: () => "HTTP request failed",
  serializers: {
    req: req => ({ id: req.id, method: req.method }),
    res: res => ({ statusCode: res.statusCode }),
    err: safeErrorFields,
  },
});
