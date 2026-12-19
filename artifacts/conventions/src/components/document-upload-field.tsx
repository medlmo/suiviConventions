import { Input } from "./ui/input";
import { Button } from "./ui/button";
import { DocumentDownloadLink } from "./document-download-link";
import { useDocumentUpload } from "../hooks/use-document-upload";
import type { DocumentUploadProps } from "../lib/document-upload";

export function DocumentUploadField(props: DocumentUploadProps) {
  const { id, value, persistedValue, field, conventionId } = props;
  const {
    inputRef,
    isUploading,
    uploadedName,
    pendingCompletion,
    validationStatus,
    error,
    retryCompletion,
    uploadFile,
    retryFinalisation,
  } = useDocumentUpload(props);
  const isStoredFile = Boolean(value?.startsWith("/objects/documents/"));
  const isPersisted = isStoredFile && value === persistedValue && conventionId != null;

  return (
    <div className="space-y-2">
      <Input
        ref={inputRef}
        id={id}
        type="file"
        accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        disabled={isUploading || Boolean(pendingCompletion)}
        aria-label="Choisir un fichier PDF ou Word de 10 Mo maximum"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          if (file) void uploadFile(file);
        }}
      />
      <p className="text-xs text-muted-foreground">PDF ou Word (.doc, .docx) — 10 Mo maximum.</p>
      {isUploading && (
        <p className="text-sm text-muted-foreground" role="status">
          {pendingCompletion
            ? "Finalisation et contrôle de structure…"
            : "Téléversement et contrôle de la structure du document…"}
        </p>
      )}
      {pendingCompletion && (
        <p className="text-sm text-amber-700" role="status">
          {validationStatus === "scanning"
            ? "Contrôle de structure en cours pour un dépôt déjà engagé."
            : "Dépôt antérieur en attente de contrôle de structure; durée maximale restante : 24 h."}
        </p>
      )}
      {!isUploading && isStoredFile && uploadedName && (
        <p className="text-sm text-muted-foreground">Fichier chargé : {uploadedName}</p>
      )}
      {!isUploading && isPersisted && (
        <DocumentDownloadLink
          className="text-sm font-medium text-primary underline underline-offset-4"
          href={`${import.meta.env.BASE_URL}api/conventions/${conventionId}/documents/${field}`}
        >
          Télécharger le fichier enregistré
        </DocumentDownloadLink>
      )}
      {!isUploading && value && !isStoredFile && (
        <p className="text-sm text-muted-foreground">
          Une ancienne référence est conservée. Choisissez un fichier pour la remplacer.
        </p>
      )}
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      {retryCompletion && !isUploading && (
        <Button type="button" variant="outline" size="sm" onClick={() => void retryFinalisation()}>
          Réessayer la validation du document
        </Button>
      )}
    </div>
  );
}
