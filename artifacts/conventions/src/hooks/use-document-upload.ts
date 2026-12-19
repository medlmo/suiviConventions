import { useEffect, useRef, useState } from "react";
import { api, ApiError, errorMessage } from "../hooks/use-auth";
import {
  clearPendingUpload,
  savePendingUpload,
  mimePourNom,
  MAX_SIZE_BYTES,
  type DocumentUploadProps,
  type UploadUrl,
  type StoredDocument,
  type UploadContext,
  type PendingCompletion,
  type CompletionResult,
  type UploadStatus,
} from "../lib/document-upload";

export function useDocumentUpload({
  field,
  documentType,
  datePvComite,
  onChange,
  onUploaded,
  onUploadingChange,
}: DocumentUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState("");
  const [uploadedName, setUploadedName] = useState("");
  const [pendingCompletion, setPendingCompletion] = useState<PendingCompletion | null>(null);
  const [retryCompletion, setRetryCompletion] = useState<(UploadContext & { objectPath: string }) | null>(null);
  const [validationStatus, setValidationStatus] = useState<"pending" | "scanning">("pending");
  const mounted = useRef(true);
  const uploadActive = useRef(false);
  const onChangeRef = useRef(onChange);
  const onUploadedRef = useRef(onUploaded);
  const pendingStorageKey =
    typeof window === "undefined" ? "" : `conventions:pending-document:${window.location.pathname}:${field}`;
  useEffect(() => {
    onChangeRef.current = onChange;
    onUploadedRef.current = onUploaded;
  }, [onChange, onUploaded]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (uploadActive.current) onUploadingChange?.(false);
    };
  }, []);
  useEffect(() => {
    if (!pendingStorageKey) return;
    try {
      const raw = window.localStorage.getItem(pendingStorageKey);
      if (!raw) return;
      const pending = JSON.parse(raw) as PendingCompletion;
      if (typeof pending.uploadId === "string" && typeof pending.name === "string") {
        setPendingCompletion(pending);
      } else {
        clearPendingUpload(pendingStorageKey);
      }
    } catch {
      clearPendingUpload(pendingStorageKey);
    }
  }, [pendingStorageKey]);

  const uploadFile = async (file: File) => {
    // Une nouvelle sélection rend caduque la reprise du fichier précédent.
    setRetryCompletion(null);
    const contentType = mimePourNom(file.name);
    if (!contentType) {
      setError("Formats acceptés : PDF ou Word (.doc, .docx).");
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    if (file.size < 1 || file.size > MAX_SIZE_BYTES) {
      setError("Le fichier doit peser au maximum 10 Mo.");
      if (inputRef.current) inputRef.current.value = "";
      return;
    }

    setIsUploading(true);
    uploadActive.current = true;
    onUploadingChange?.(true);
    setError("");
    setPendingCompletion(null);
    try {
      const upload = await api<UploadUrl>("/storage/uploads/request-url", {
        method: "POST",
        body: JSON.stringify({ name: file.name, size: file.size, contentType }),
      });
      const response = await fetch(upload.uploadURL, {
        method: "PUT",
        headers: { "Content-Type": contentType },
        body: file,
        credentials: "same-origin",
      });
      if (!response.ok) {
        const failure = await response.json().catch(() => null);
        throw new ApiError(response.status, failure?.error ?? "Le téléversement du fichier a échoué.");
      }

      const completion = {
        objectPath: upload.objectPath,
        name: file.name,
        ...(field === "pv" ? { datePvComite } : {}),
        ...(documentType ? { documentType } : {}),
      };
      if (mounted.current) setRetryCompletion(completion);
      await finaliserTeleversement(completion);
    } catch (uploadError) {
      if (mounted.current) setError(errorMessage(uploadError));
    } finally {
      uploadActive.current = false;
      if (mounted.current) {
        setIsUploading(false);
        onUploadingChange?.(false);
      }
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const accepterDocument = (stored: StoredDocument, context: UploadContext) => {
    if (!mounted.current) return;
    clearPendingUpload(pendingStorageKey);
    setPendingCompletion(null);
    setError("");
    onChangeRef.current(stored.objectPath);
    onUploadedRef.current?.({
      ...stored,
      datePvComite: context.datePvComite,
      documentType: context.documentType,
    });
    setUploadedName(stored.name);
  };

  const finaliserTeleversement = async (completion: UploadContext & { objectPath: string }) => {
    try {
      const result = await api<CompletionResult>("/storage/uploads/complete", {
        method: "POST",
        body: JSON.stringify({ objectPath: completion.objectPath, name: completion.name }),
      });
      if (!("objectPath" in result)) {
        const pending: PendingCompletion = {
          uploadId: result.uploadId,
          name: completion.name,
          ...(completion.datePvComite ? { datePvComite: completion.datePvComite } : {}),
          ...(completion.documentType ? { documentType: completion.documentType } : {}),
        };
        savePendingUpload(pendingStorageKey, pending);
        if (mounted.current) {
          setRetryCompletion(null);
          setPendingCompletion(pending);
          setValidationStatus("pending");
          setError("");
        }
        return;
      }
      setRetryCompletion(null);
      accepterDocument(result, completion);
    } catch (cause) {
      if (!mounted.current) return;
      if (cause instanceof ApiError && cause.code === "DOCUMENT_CHECK_UNAVAILABLE") {
        setError("Le contrôle de structure est temporairement indisponible. Réessayez la validation du document.");
        return;
      }
      setRetryCompletion(null);
      setPendingCompletion(null);
      setError(errorMessage(cause));
    }
  };

  const retryFinalisation = async () => {
    if (!retryCompletion || uploadActive.current) return;
    setIsUploading(true);
    uploadActive.current = true;
    onUploadingChange?.(true);
    setError("");
    try {
      await finaliserTeleversement(retryCompletion);
    } finally {
      uploadActive.current = false;
      if (mounted.current) {
        setIsUploading(false);
        onUploadingChange?.(false);
      }
    }
  };

  useEffect(() => {
    if (!pendingCompletion) return;
    let active = true;
    let checking = false;
    const verifier = async () => {
      if (checking) return;
      checking = true;
      try {
        const result = await api<UploadStatus>(
          `/storage/uploads/${encodeURIComponent(pendingCompletion.uploadId)}`,
        );
        if (!active) return;
        if (result.status === "ready" && result.document) {
          accepterDocument(result.document, pendingCompletion);
        } else if (result.status === "rejected") {
          clearPendingUpload(pendingStorageKey);
          setPendingCompletion(null);
          setError("Le fichier n’a pas passé les contrôles de structure. Il n’est pas disponible.");
        } else {
          setValidationStatus(result.status === "scanning" ? "scanning" : "pending");
        }
      } catch (cause) {
        if (!active) return;
        if (cause instanceof ApiError && cause.status === 404) {
          clearPendingUpload(pendingStorageKey);
          setPendingCompletion(null);
          setError("Le délai de validation du dépôt a expiré. Sélectionnez à nouveau le fichier.");
        } else {
          setError("La vérification est temporairement indisponible; le fichier reste en attente.");
        }
      } finally {
        checking = false;
      }
    };
    void verifier();
    const timer = window.setInterval(() => void verifier(), 5_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [pendingCompletion?.uploadId, pendingStorageKey]);

  return {
    inputRef,
    isUploading,
    uploadedName,
    pendingCompletion,
    validationStatus,
    error,
    retryCompletion,
    uploadFile,
    retryFinalisation,
  };
}
