import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { FieldErrors } from "react-hook-form";
import { getGetConventionQueryKey, type Convention } from "@workspace/api-client-react";
import { api, ApiError, errorMessage } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { natureAvancementEligible } from "@/lib/avancement-physique";
import { updatePayload } from "@/lib/convention-payload";
import { invalidateConventionViews } from "@/lib/convention-cache";
import type { ConventionDetailInput, ConventionDetailValues } from "@/lib/convention-detail-schema";
import type { EcheanceCalculee } from "@/lib/echeances";
import type { useConventionDraft } from "./use-convention-draft";

interface ActionOptions {
  draft: ReturnType<typeof useConventionDraft>;
  canEdit: boolean;
  isFetching: boolean;
  uploading: boolean;
  referenceReady: boolean;
  deadline: EcheanceCalculee | null;
  refetch: () => void;
  navigateToList: () => void;
}

export function useConventionActions({
  draft,
  canEdit,
  isFetching,
  uploading,
  referenceReady,
  deadline,
  refetch,
  navigateToList,
}: ActionOptions) {
  const { baseConvention, form, hasConflict, reportConflict, acceptVersion, setDeleteDialogOpen } = draft;
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [action, setAction] = useState<"save" | "delete" | null>(null);
  const busy = action !== null;
  const saveDisabled = busy || uploading || isFetching || !referenceReady || hasConflict;
  const deleteDisabled = busy || hasConflict;

  function showFailure(error: unknown) {
    if (error instanceof ApiError && (error.status === 409 || error.status === 404)) {
      reportConflict();
      refetch();
    }
    toast({ variant: "destructive", title: "Erreur", description: errorMessage(error) });
  }

  async function onSubmit(data: ConventionDetailValues) {
    if (!canEdit || !baseConvention || busy || hasConflict || isFetching || uploading) return;
    if (!referenceReady) {
      toast({
        variant: "destructive",
        title: "Référentiel indisponible",
        description: "Réessayez avant d’enregistrer.",
      });
      return;
    }
    const payload = updatePayload(
      data,
      baseConvention.version,
      form.getFieldState("situationVersements").isDirty,
      deadline,
    );
    if (!payload) return;
    const id = baseConvention.id;
    setAction("save");
    try {
      const updated = await api<Convention>(`/conventions/${id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      const key = getGetConventionQueryKey(id);
      const cached = queryClient.getQueryData<Convention>(key);
      if (!cached || cached.version <= updated.version) queryClient.setQueryData(key, updated);
      acceptVersion(updated);
      invalidateConventionViews(queryClient);
      toast({
        title: "Convention mise à jour",
        description: "Les modifications ont été enregistrées avec succès.",
      });
    } catch (error) {
      showFailure(error);
    } finally {
      setAction(null);
    }
  }

  const onInvalid = (erreurs: FieldErrors<ConventionDetailInput>) => {
    if (Object.keys(erreurs).every((cle) => cle === "situationVersements")) {
      document.getElementById("situation-versements")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } else if (Object.keys(erreurs).every((cle) => cle === "suiviFinancier")) {
      document.getElementById("suivi-financier")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } else if (Object.keys(erreurs).every((cle) => cle === "avancementPhysiqueAjoute")) {
      document
        .getElementById(
          natureAvancementEligible(form.getValues("nature"))
            ? "avancement-physique"
            : "avancement-physique-alerte",
        )
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    toast({
      variant: "destructive",
      title: "Formulaire incomplet",
      description: "Corrigez les champs signalés avant d’enregistrer.",
    });
  };

  async function handleDelete() {
    if (deleteDisabled || !canEdit || !baseConvention) return;
    const { id, version } = baseConvention;
    setAction("delete");
    try {
      await api<void>(`/conventions/${id}?version=${encodeURIComponent(String(version))}`, { method: "DELETE" });
      toast({ title: "Convention supprimée" });
      invalidateConventionViews(queryClient);
      queryClient.removeQueries({ queryKey: getGetConventionQueryKey(id) });
      setDeleteDialogOpen(false);
      navigateToList();
    } catch (error) {
      showFailure(error);
    } finally {
      setAction(null);
    }
  }

  return {
    submit: form.handleSubmit(onSubmit, onInvalid),
    handleDelete,
    saving: action === "save",
    isDeleting: action === "delete",
    saveDisabled,
    deleteDisabled,
  };
}
