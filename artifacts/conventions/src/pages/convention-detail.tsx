import { useLocation, useParams } from "wouter";
import { useState } from "react";
import { getGetConventionQueryKey, useGetConvention } from "@workspace/api-client-react";
import { canEditConvention, useAuth } from "@/hooks/use-auth";
import { ArrowLeft } from "lucide-react";
import { Form } from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import { useConventionDraft } from "./convention-detail/use-convention-draft";
import { useConventionActions } from "./convention-detail/use-convention-actions";
import { useConventionDeadline } from "./convention-detail/use-convention-deadline";
import { ConventionActions, DeleteConventionDialog } from "./convention-detail/convention-actions";
import { ConventionSkeleton, ConventionLoadFailure } from "./convention-detail/convention-load-state";
import { ConventionTitleFields, ConventionTrackingFields } from "./convention-detail/convention-fields";
import { useReferenceData } from "@/hooks/use-reference-data";
import { AlerteBadge } from "@/components/alerte-badge";
import { ConventionDetailFinancialFields } from "@/components/convention-detail-financial-fields";
import { ConventionDetailIdentification } from "@/components/convention-detail-identification";
import { ConventionDetailMonitoringFields } from "@/components/convention-detail-monitoring-fields";
import { ConventionConflictDialog } from "@/components/convention-conflict-dialog";

export default function ConventionDetail() {
  const params = useParams();
  const id = parseInt(params.id || "0", 10);
  return <ConventionDetailEditor key={id} id={id} />;
}

function ConventionDetailEditor({ id }: { id: number }) {
  const [, setLocation] = useLocation();
  const navigateToList = () =>
    setLocation(`/conventions${window.location.search}`, {
      state: { conventionList: window.history.state?.conventionList },
    });
  const [uploadsEnCours, setUploadsEnCours] = useState(0);
  const { user } = useAuth();
  const reference = useReferenceData();

  const {
    data: fetchedConvention,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useGetConvention(id, {
    query: {
      enabled: !!id,
      queryKey: getGetConventionQueryKey(id),
    },
  });

  const draft = useConventionDraft(fetchedConvention, uploadsEnCours);
  const {
    convention,
    baseConvention,
    form,
    newerConvention,
    hasConflict,
    setDeleteDialogOpen,
    setConflictDialogOpen,
  } = draft;
  const canEdit = !!user && !!convention && canEditConvention(user, convention);
  const { echeanceCalculee, calculTheorique, dateHistoriqueManuelle, dernierComite } = useConventionDeadline(
    form,
    convention,
    canEdit,
    !!baseConvention,
  );
  const actions = useConventionActions({
    draft,
    canEdit,
    isFetching,
    uploading: uploadsEnCours > 0,
    referenceReady: !!reference.data,
    deadline: echeanceCalculee,
    refetch,
    navigateToList,
  });
  const openDelete = () => setDeleteDialogOpen(true);

  if (isLoading || (!isError && convention && !baseConvention)) return <ConventionSkeleton />;
  const status = (error as { status?: number } | null)?.status;
  if (!convention || (isError && [401, 403, 404].includes(status ?? 0))) {
    return (
      <ConventionLoadFailure
        error={error}
        missing={status === 404 || !isError}
        navigateToList={navigateToList}
        refetch={refetch}
      />
    );
  }

  return (
    <div className="space-y-6 pb-20 animate-in fade-in duration-300">
      <div className="flex items-center gap-4">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Retour à la liste"
          onClick={navigateToList}
          className="rounded-full"
        >
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <h1 className="text-2xl font-bold">Fiche Convention</h1>
        <div className="ml-auto flex items-center gap-3 flex-wrap justify-end">
          <AlerteBadge alerte={convention.alerte} className="text-base px-3 py-1 mr-4" />
          {canEdit && <ConventionActions actions={actions} onDelete={openDelete} toolbar />}
        </div>
      </div>
      {!canEdit && (
        <div className="rounded-lg border border-primary/20 bg-accent/50 p-4 text-sm text-primary">
          Consultation uniquement : cette convention est hors de votre périmètre de modification.
        </div>
      )}
      {hasConflict && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <span className="text-sm text-destructive">
            {newerConvention
              ? "Une version plus récente existe. Votre brouillon est conservé et doit être comparé avant de continuer."
              : "La version du serveur doit être vérifiée. Votre brouillon reste conservé."}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={isFetching || uploadsEnCours > 0}
            onClick={() => (newerConvention ? setConflictDialogOpen(true) : void refetch())}
          >
            {newerConvention ? "Comparer les versions" : "Récupérer la version actuelle"}
          </Button>
        </div>
      )}
      {isError && (
        <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          La dernière version n’a pas pu être vérifiée. Votre fiche et votre brouillon restent affichés.
          <Button variant="outline" size="sm" className="ms-3" onClick={() => void refetch()}>
            Réessayer
          </Button>
        </div>
      )}

      <Form {...form}>
        <form onSubmit={actions.submit} className="space-y-6">
          <fieldset disabled={!canEdit || actions.saving || hasConflict} className="space-y-6 min-w-0">
            <ConventionTitleFields form={form} />
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Colonne Gauche */}
              <div className="space-y-6">
                <ConventionDetailIdentification
                  form={form}
                  rattachementChoisi={form.watch("rattachement")}
                  reference={reference.data}
                />
                <ConventionDetailFinancialFields form={form} />
              </div>

              {/* Colonne Droite */}
              <ConventionDetailMonitoringFields
                form={form}
                convention={convention}
                id={id}
                canEdit={canEdit && !hasConflict}
                echeanceCalculee={echeanceCalculee}
                calculTheorique={calculTheorique}
                dateHistoriqueManuelle={dateHistoriqueManuelle}
                dernierComite={dernierComite}
                onUploadingChange={(active) => setUploadsEnCours((count) => count + (active ? 1 : -1))}
              />
            </div>
            <ConventionTrackingFields
              form={form}
              convention={convention}
              canEdit={canEdit}
              hasConflict={hasConflict}
            />
          </fieldset>
          {canEdit && (
            <div className="flex flex-wrap justify-end gap-3 border-t border-border pt-5">
              <ConventionActions actions={actions} onDelete={openDelete} />
            </div>
          )}
        </form>
      </Form>
      <DeleteConventionDialog
        title={convention.nomConvention}
        open={draft.deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        actions={actions}
      />
      <ConventionConflictDialog
        {...draft.conflictDialog}
        disabled={!newerConvention || actions.saving || uploadsEnCours > 0}
      />
    </div>
  );
}
