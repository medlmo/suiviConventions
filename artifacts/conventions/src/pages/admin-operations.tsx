import type { AdminOperationalError, GetAdminOperationalErrorsParams } from "@workspace/api-client-react";
import { useState } from "react";
import { Activity, AlertTriangle, CheckCircle2, Clock3, Database, HardDrive, RefreshCw, ShieldAlert } from "lucide-react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useAdminDocumentStorageMetrics, useOperationalErrorJournal, useOperationsSnapshot } from "@/hooks/use-operational-health";
import { errorMessage } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CommitteeMailLog } from "@/components/committee-mail-log";

const dateFormatter = new Intl.DateTimeFormat("fr-MA", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Africa/Casablanca",
});

const documentReasonLabels: Record<NonNullable<AdminOperationalError["reasonCode"]>, string> = {
  STORAGE_MARKED_REJECTED: "Le stockage avait déjà marqué le fichier comme rejeté.",
  DOCUMENT_TYPE_UNSUPPORTED: "Le format du document n’est pas pris en charge.",
  DOCX_ZIP_INVALID: "L’archive DOCX est illisible.",
  DOCX_DUPLICATE_ENTRY: "L’archive DOCX contient des entrées dupliquées.",
  DOCX_ENTRY_COUNT_LIMIT_EXCEEDED: "L’archive DOCX contient trop d’éléments.",
  DOCX_TOTAL_EXPANDED_SIZE_LIMIT_EXCEEDED: "Le volume total décompressé du DOCX dépasse la limite autorisée.",
  DOCX_SINGLE_ENTRY_SIZE_LIMIT_EXCEEDED: "Un élément décompressé du DOCX dépasse la taille autorisée.",
  DOCX_PACKAGE_METADATA_TOO_LARGE: "Les fichiers de description du paquet DOCX dépassent la taille autorisée.",
  DOCX_ENTRY_ENCRYPTED: "L’archive DOCX contient une entrée chiffrée.",
  DOCX_COMPRESSION_UNSUPPORTED: "L’archive DOCX utilise une compression non prise en charge.",
  DOCX_COMPRESSION_RATIO_EXCEEDED: "Le taux de compression de l’archive DOCX dépasse la limite autorisée.",
  DOCX_UNSAFE_ENTRY_NAME: "L’archive DOCX contient un chemin interne non autorisé.",
  DOCX_SYMLINK_ENTRY: "L’archive DOCX contient un lien symbolique.",
  DOCX_FORBIDDEN_CONTENT: "L’archive DOCX contient un élément interdit.",
  DOCX_INVALID_DIRECTORY_ENTRY: "L’archive DOCX contient un dossier interne invalide.",
  DOCX_ENTRY_READ_FAILED: "Une entrée de l’archive DOCX n’a pas pu être lue.",
  DOCX_ENTRY_SIZE_MISMATCH: "La taille déclarée d’une entrée DOCX ne correspond pas à son contenu.",
  DOCX_ENTRY_CHECKSUM_MISMATCH: "La somme de contrôle d’une entrée DOCX est invalide.",
  DOCX_XML_INVALID: "Un fichier XML interne au DOCX est invalide ou interdit.",
  DOCX_XML_DECLARATION_FORBIDDEN: "Un fichier XML interne au DOCX contient une déclaration interdite.",
  DOCX_RELATIONSHIPS_TOO_LARGE: "Les relations internes du DOCX dépassent la limite autorisée.",
  DOCX_EXTERNAL_RELATIONSHIP_REJECTED: "Le DOCX contient une relation externe non autorisée.",
  DOCX_REQUIRED_PART_MISSING: "Une partie indispensable du document DOCX est absente.",
  DOCX_PACKAGE_STRUCTURE_INVALID: "La structure interne du paquet DOCX est invalide.",
  PDF_SIGNATURE_INVALID: "La signature du fichier PDF est invalide.",
  PDF_QPDF_CHECK_FAILED: "Le contrôle structurel du PDF a échoué.",
  PDF_PASSWORD_REQUIRED: "Le PDF est protégé par un mot de passe.",
  PDF_CROSS_REFERENCE_INVALID: "La table de références du PDF est invalide.",
  PDF_TRAILER_INVALID: "La fin du document PDF est invalide.",
  PDF_QPDF_WARNING: "Le contrôle du PDF a émis un avertissement.",
  DOCUMENT_TOOL_UNAVAILABLE: "L’outil de validation est indisponible.",
  DOCUMENT_TOOL_TIMEOUT: "L’outil de validation a dépassé son délai.",
  DOCUMENT_TOOL_OUTPUT_LIMIT: "L’outil de validation a dépassé la taille de diagnostic autorisée.",
  DOC_SIGNATURE_INVALID: "La signature de l’ancien format Word est invalide.",
  DOC_COMPOUND_FILE_INVALID: "Le conteneur de l’ancien format Word est invalide.",
  DOC_REQUIRED_STREAM_MISSING: "Un flux indispensable du document Word est absent ou illisible.",
  DOC_MACRO_DETECTED: "Une macro a été détectée dans l’ancien format Word.",
  DOC_WORD_STREAM_INVALID: "Le flux principal de l’ancien document Word est invalide.",
  DOC_ENCRYPTED: "L’ancien document Word est chiffré ou protégé.",
  DOC_FIB_STRUCTURE_INVALID: "L’en-tête structurel de l’ancien document Word est invalide.",
  DOC_TEXT_TABLE_INVALID: "La table de texte de l’ancien document Word est invalide.",
};

function duree(value: number | null): string {
  if (value === null) return "—";
  return value >= 1_000 ? `${(value / 1_000).toFixed(1)} s` : `${value} ms`;
}

function formatStorageBytes(value: number): string {
  if (value < 1_024) return `${value.toLocaleString("fr-FR")} o`;
  const megabytes = value / (1_024 * 1_024);
  if (megabytes < 1_024) return `${megabytes.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} Mo`;
  return `${(megabytes / 1_024).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} Go`;
}

const eventLabels = {
  session: "Session inactive",
  security: "Authentification et accès",
  document: "Document refusé",
  technical: "Incident technique",
  request: "Autre requête refusée",
} satisfies Record<AdminOperationalError["category"], string>;

const journalFilters = {
  incidents: "Incidents hors sessions",
  all: "Tous les événements",
  ...eventLabels,
  server: "Erreurs serveur (5xx)",
  client: "Requêtes refusées (4xx)",
};
type JournalFilter = keyof typeof journalFilters;

const storageOperationLabels = {
  upload_transfer: "1 · Réception du fichier",
  validation_wait: "2 · Attente du contrôle",
  structure_check: "3 · Contrôle de structure",
  document_upload: "4 · Écriture du document",
  upload_total: "Total du dépôt",
  document_download: "Lecture d’un document",
  document_delete: "Suppression d’un document",
  quarantine_download: "Lecture en quarantaine",
  quarantine_delete: "Suppression en quarantaine",
} as const;
const storageOrder = Object.keys(storageOperationLabels);

function formatStatus(status: "unknown" | "ready" | "unavailable") {
  if (status === "ready") return "Disponible";
  if (status === "unavailable") return "Indisponible";
  return "En attente";
}

function MetricCard({ title, value, detail, icon: Icon, testId }: {
  title: string;
  value: string;
  detail: string;
  icon: typeof Activity;
  testId: string;
}) {
  return <Card data-testid={testId}>
    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
      <CardTitle className="text-sm font-medium">{title}</CardTitle>
      <Icon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
    </CardHeader>
    <CardContent>
      <div className="text-2xl font-semibold tabular-nums">{value}</div>
      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
    </CardContent>
  </Card>;
}

export default function AdminOperations() {
  const [errorOffset, setErrorOffset] = useState(0);
  const [filter, setFilter] = useState<JournalFilter>("incidents");
  const errorParams: GetAdminOperationalErrorsParams = { limit: 25, offset: errorOffset };
  if (filter === "client" || filter === "server") errorParams.statusClass = filter;
  else if (filter !== "all") errorParams.category = filter;
  const query = useOperationsSnapshot();
  const storageMetrics = useAdminDocumentStorageMetrics();
  const errorJournal = useOperationalErrorJournal(errorParams);
  if (query.isPending) {
    return <div className="space-y-6" aria-label="Chargement de la surveillance">
      <Skeleton className="h-20 w-full" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-28" />)}</div>
      <Skeleton className="h-40 w-full" />
    </div>;
  }
  if (query.isError || !query.data) {
    return <Card><CardContent className="py-12 text-center">
      <p role="alert" data-testid="status-operations-error">{errorMessage(query.error)}</p>
      <Button className="mt-4" variant="outline" onClick={() => void query.refetch()} data-testid="button-retry-operations">
        <RefreshCw className="mr-2 h-4 w-4" /> Réessayer
      </Button>
    </CardContent></Card>;
  }

  const snapshot = query.data;
  const database = snapshot.database;
  const dependencyIcon = (status: string) => status === "ready" ? CheckCircle2 : AlertTriangle;
  const DatabaseIcon = dependencyIcon(database.status);

  return <div className="space-y-6 pb-12">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <span className="text-xs font-bold uppercase tracking-widest text-secondary">Administration / supervision</span>
        <h1 className="mt-2 text-3xl font-semibold">État du service</h1>
        <p className="mt-1 text-muted-foreground">Disponibilité, performances et alertes actives.</p>
      </div>
       <Button variant="outline" onClick={() => { void query.refetch(); void storageMetrics.refetch(); void errorJournal.refetch(); }} disabled={query.isFetching || storageMetrics.isFetching || errorJournal.isFetching} data-testid="button-refresh-operations">
        <RefreshCw className={`mr-2 h-4 w-4 ${query.isFetching ? "animate-spin" : ""}`} /> Actualiser
      </Button>
    </div>

    <section aria-label="Disponibilité de la base de données" className="grid gap-4">
      <Card data-testid="status-database">
        <CardContent className="flex items-center gap-4 p-5">
          <DatabaseIcon className={`h-6 w-6 ${database.status === "ready" ? "text-emerald-600" : "text-destructive"}`} aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-semibold">Base de données : {formatStatus(database.status)}</p>
            <p className="text-sm text-muted-foreground">
              {database.latencyMs === null ? "Temps de réponse indisponible" : `Réponse en ${duree(database.latencyMs)}`}
            </p>
          </div>
        </CardContent>
      </Card>
    </section>

    <section aria-label="Performances du stockage documentaire" className="space-y-3" data-testid="document-storage-performance">
      <div>
        <h2 className="text-lg font-semibold">Téléversements et stockage documentaire</h2>
        <p className="text-sm text-muted-foreground">
          Le total va de la réservation à la réponse du serveur, y compris les pauses et les reprises.
          Chaque tentative de finalisation ou transfert échoué compte une fois. Les étapes sont mesurées séparément.
          Toutes les instances · 30 jours.
        </p>
      </div>
      {storageMetrics.isPending ? (
        <Skeleton className="h-36 w-full" />
      ) : storageMetrics.isError || !storageMetrics.data ? (
        <Card><CardContent className="flex flex-wrap items-center gap-3 py-5" role="alert">
          <p className="text-sm text-destructive">Les performances du stockage documentaire sont indisponibles : {errorMessage(storageMetrics.error)}</p>
          <Button size="sm" variant="outline" onClick={() => void storageMetrics.refetch()}>Réessayer</Button>
        </CardContent></Card>
      ) : storageMetrics.data.operations.length === 0 ? (
        <Card><CardContent className="flex items-center gap-3 py-6 text-sm text-muted-foreground" data-testid="empty-document-storage-metrics">
          <HardDrive className="h-5 w-5 shrink-0" aria-hidden="true" />
          Aucune opération documentaire enregistrée pendant les 30 derniers jours.
        </CardContent></Card>
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full min-w-[850px] text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="px-4 py-3 font-medium">Opération</th>
                  <th className="px-3 py-3 text-right font-medium">Nombre</th>
                  <th className="px-3 py-3 text-right font-medium">Échecs</th>
                  <th className="px-3 py-3 text-right font-medium">Moyenne</th>
                  <th className="px-3 py-3 text-right font-medium">p50</th>
                  <th className="px-3 py-3 text-right font-medium">p95</th>
                  <th className="px-3 py-3 text-right font-medium">Maximum</th>
                  <th className="px-4 py-3 text-right font-medium">Volume réussi</th>
                </tr>
              </thead>
              <tbody>
                {[...storageMetrics.data.operations].sort((a, b) =>
                  storageOrder.indexOf(a.operation) - storageOrder.indexOf(b.operation)
                ).map(operation => (
                  <tr key={operation.operation} className="border-b last:border-0" data-testid={`document-storage-${operation.operation}`}>
                    <th scope="row" className="px-4 py-3 text-left font-medium">{storageOperationLabels[operation.operation]}</th>
                    <td className="px-3 py-3 text-right tabular-nums">{operation.requestCount.toLocaleString("fr-FR")}</td>
                    <td className={`px-3 py-3 text-right tabular-nums ${operation.failedCount ? "font-semibold text-destructive" : ""}`}>{operation.failedCount.toLocaleString("fr-FR")}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{duree(operation.averageDurationMs)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{duree(operation.p50DurationMs)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{duree(operation.p95DurationMs)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{duree(operation.maxDurationMs)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{operation.operation === "validation_wait" || operation.operation === "structure_check"
                      ? "—" : formatStorageBytes(operation.bytesProcessed)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
      <p className="text-xs text-muted-foreground">
        Les durées couvrent les appels de lecture, écriture et suppression auprès du stockage; le contrôle des fichiers n’est pas inclus dans la durée d’écriture.
      </p>
    </section>

    <section aria-label="Métriques HTTP sur cinq minutes" className="space-y-3">
      <div><h2 className="text-lg font-semibold">Performances HTTP</h2><p className="text-sm text-muted-foreground">Fenêtre glissante de cinq minutes · disponibilité de cette instance</p></div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard title="Requêtes" value={snapshot.requests.total.toLocaleString("fr-FR")} detail={`${snapshot.requests.rejected} refus 4xx hors vérifications de session`} icon={Activity} testId="metric-request-count" />
        <MetricCard title="Erreurs serveur" value={`${snapshot.requests.errorRatePercent.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %`} detail={`${snapshot.requests.serverErrors} réponses 5xx`} icon={ShieldAlert} testId="metric-error-rate" />
        <MetricCard title="Latence p95" value={duree(snapshot.requests.p95LatencyMs)} detail={`p50 ${duree(snapshot.requests.p50LatencyMs)} · p99 ${duree(snapshot.requests.p99LatencyMs)}`} icon={Clock3} testId="metric-latency-percentiles" />
        <MetricCard title="Requêtes lentes" value={snapshot.requests.slow.toLocaleString("fr-FR")} detail="Durée supérieure ou égale à 2 secondes" icon={Clock3} testId="metric-slow-requests" />
      </div>
    </section>

    <Card data-testid="operational-error-journal">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle>Journal des erreurs</CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            Les vérifications de session sans connexion active sont conservées sous « Session inactive ».
            Conservation de 30 jours.
          </p>
        </div>
        <Select value={filter} onValueChange={value => {
          if (Object.hasOwn(journalFilters, value)) {
            setFilter(value as JournalFilter);
            setErrorOffset(0);
          }
        }}>
          <SelectTrigger className="w-full sm:w-72" aria-label="Filtrer le journal des erreurs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(journalFilters).map(([key, label]) => (
              <SelectItem key={key} value={key}>{label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent className="space-y-3">
        {errorJournal.isPending ? (
          <Skeleton className="h-32 w-full" />
        ) : errorJournal.isError || !errorJournal.data ? (
          <div className="flex flex-wrap items-center gap-3" role="alert">
            <p className="text-sm text-destructive">Le journal des erreurs est indisponible : {errorMessage(errorJournal.error)}</p>
            <Button size="sm" variant="outline" onClick={() => void errorJournal.refetch()}>Réessayer</Button>
          </div>
        ) : errorJournal.data.items.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground" data-testid="empty-operational-error-journal">
            Aucun événement pour ce filtre sur les 30 derniers jours.
          </p>
        ) : (
          <>
            <p className="text-xs text-muted-foreground">
              {errorJournal.data.total.toLocaleString("fr-FR")} événement{errorJournal.data.total > 1 ? "s" : ""}
              {" · "}Page {Math.floor(errorJournal.data.offset / errorJournal.data.limit) + 1}
              {" / "}{Math.max(1, Math.ceil(errorJournal.data.total / errorJournal.data.limit))}
            </p>
            <div className="space-y-2">
              {errorJournal.data.items.map(entry => (
                <article key={entry.id} className="space-y-2 rounded-lg border p-3" data-testid={`operational-error-${entry.id}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={entry.status >= 500 ? "destructive" : "outline"}>{entry.status}</Badge>
                    <Badge variant="outline">{eventLabels[entry.category]}</Badge>
                    <code className="break-all text-xs">{entry.method ?? "WORKER"} {entry.route}</code>
                    <time className="ml-auto text-xs text-muted-foreground" dateTime={entry.occurredAt}>
                      {dateFormatter.format(new Date(entry.occurredAt))}
                    </time>
                  </div>
                  <p className="text-sm font-medium">{entry.category === "session"
                    ? "Aucune session active lors de la vérification."
                    : entry.errorCode + (entry.errorType ? " · " + entry.errorType : "")}</p>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span>Événement : <code>{entry.event}</code></span>
                    <span>Opération : <code>{entry.operation}</code></span>
                    {entry.databaseCode && <span>SQLSTATE : <code>{entry.databaseCode}</code></span>}
                    {entry.databaseRelation && <span>Relation : <code>{entry.databaseRelation}</code></span>}
                    {entry.databaseRoutine && <span>Routine PostgreSQL : <code>{entry.databaseRoutine}</code></span>}
                    {entry.databaseSeverity && <span>Sévérité : <code>{entry.databaseSeverity}</code></span>}
                    {entry.databaseConstraint && <span>Contrainte : <code>{entry.databaseConstraint}</code></span>}
                    {entry.systemCode && <span>Système : <code>{entry.systemCode}</code></span>}
                    {entry.durationMs !== null && <span>Durée : {duree(entry.durationMs)}</span>}
                  </div>
                  {entry.databaseMessage && <p className="break-words text-xs">{entry.databaseMessage}</p>}
                  {entry.reasonCode && (
                    <p className="break-words text-xs">{documentReasonLabels[entry.reasonCode]} <code>{entry.reasonCode}</code></p>
                  )}
                  <p className="break-all text-[11px] text-muted-foreground">
                    Événement #{entry.id}{entry.requestId ? ` · Requête ${entry.requestId}` : ""}
                  </p>
                </article>
              ))}
            </div>
            <div className="flex flex-wrap justify-between gap-2 border-t pt-3">
              <Button size="sm" variant="outline" disabled={errorJournal.data.offset === 0 || errorJournal.isFetching}
                onClick={() => setErrorOffset(Math.max(0, errorOffset - errorJournal.data.limit))}>
                <ChevronLeft className="mr-1 h-4 w-4" />Plus récents
              </Button>
              <Button size="sm" variant="outline" disabled={errorOffset + errorJournal.data.limit >= errorJournal.data.total || errorJournal.isFetching}
                onClick={() => setErrorOffset(errorOffset + errorJournal.data.limit)}>
                Plus anciens<ChevronRight className="ml-1 h-4 w-4" />
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>

    <CommitteeMailLog />

    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><AlertTriangle className="h-5 w-5" aria-hidden="true" /> Alertes actives</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {snapshot.alerts.length === 0
          ? <p className="text-sm text-muted-foreground" data-testid="status-no-operations-alerts">Aucune anomalie active détectée.</p>
          : snapshot.alerts.map(alert => <article
            key={alert.id}
            className={`rounded-lg border p-4 ${alert.severity === "critical" ? "border-destructive/40 bg-destructive/5" : "border-amber-500/40 bg-amber-500/5"}`}
            role="alert"
            data-testid={`alert-operations-${alert.id}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">{alert.title}</h3>
              <span className="text-xs text-muted-foreground">Depuis {dateFormatter.format(new Date(alert.since))}</span>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{alert.description}</p>
          </article>)}
        <p className="border-t pt-3 text-xs text-muted-foreground">
          Alertes calculées à partir des seuils d’erreurs (5 % après 20 requêtes), de latence p95 (2 s après 20 requêtes) et de disponibilité de la base.
        </p>
      </CardContent>
    </Card>

    <p className="text-xs text-muted-foreground">
      Échantillon actualisé le {dateFormatter.format(new Date(snapshot.generatedAt))}. Les compteurs sont locaux à cette instance et sont remis à zéro au redémarrage.
    </p>
  </div>;
}
