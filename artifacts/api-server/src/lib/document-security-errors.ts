import type { OpenApiTypes } from "@workspace/api-zod";

export type DocumentRejectionReason = Exclude<OpenApiTypes.DocumentRejectionReason, null>;

export class DocumentSecurityError extends Error {
  readonly code: "DOCUMENT_REJECTED" | "DOCUMENT_CHECK_UNAVAILABLE";
  readonly status: number;
  readonly reasonCode: DocumentRejectionReason | null;

  constructor(
    message: string,
    code: "DOCUMENT_REJECTED" | "DOCUMENT_CHECK_UNAVAILABLE",
    status = code === "DOCUMENT_REJECTED" ? 423 : 503,
    reasonCode: DocumentRejectionReason | null = null,
  ) {
    super(message);
    this.code = code;
    this.status = status;
    this.reasonCode = reasonCode;
    this.name = "DocumentSecurityError";
  }
  get securityStatus(): "rejected" | null {
    return this.code === "DOCUMENT_REJECTED" ? "rejected" : null;
  }
}

export function documentRejected(reasonCode: DocumentRejectionReason): DocumentSecurityError {
  return new DocumentSecurityError(
    "Le fichier n’a pas passé les contrôles de structure autorisés.",
    "DOCUMENT_REJECTED",
    423,
    reasonCode,
  );
}
