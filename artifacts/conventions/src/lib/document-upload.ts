type DocumentField = "documentConvention" | "pv";

export type UploadUrl = {
  uploadURL: string;
  objectPath: string;
};

export type StoredDocument = {
  objectPath: string;
  name: string;
  contentType: string;
  size: number;
  datePvComite?: string;
  documentType?: "convention" | "avenant" | "pv";
};

export type UploadContext = {
  name: string;
  datePvComite?: string;
  documentType?: "convention" | "avenant" | "pv";
};
export type PendingCompletion = UploadContext & { uploadId: string };
export type CompletionResult = StoredDocument | { status: "pending"; uploadId: string; expiresAt: string };
export type UploadStatus = {
  status: "pending" | "scanning" | "ready" | "rejected";
  expiresAt: string;
  document?: Omit<StoredDocument, "datePvComite" | "documentType"> & { generation?: string };
};

export type DocumentUploadProps = {
  id: string;
  field: DocumentField;
  documentType?: "convention" | "avenant" | "pv";
  datePvComite?: string;
  value?: string | null;
  persistedValue?: string | null;
  conventionId?: number;
  onChange: (value: string | null) => void;
  onUploaded?: (document: StoredDocument) => void;
  onUploadingChange?: (uploading: boolean) => void;
};

export const MAX_SIZE_BYTES = 10 * 1024 * 1024;
const MIME_BY_EXTENSION: Record<string, string> = {
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export function savePendingUpload(key: string, pending: PendingCompletion): void {
  try {
    if (key) window.localStorage.setItem(key, JSON.stringify(pending));
  } catch {
    /* Le suivi reste actif dans cette page. */
  }
}

export function clearPendingUpload(key: string): void {
  try {
    if (key) window.localStorage.removeItem(key);
  } catch {
    /* Le statut serveur reste la source de vérité. */
  }
}

export function mimePourNom(nom: string): string | null {
  return MIME_BY_EXTENSION[nom.slice(nom.lastIndexOf(".")).toLowerCase()] ?? null;
}
