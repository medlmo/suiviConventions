import { useLocation, useParams } from "wouter";
import { 
  useGetConvention, 
  getGetConventionQueryKey,
  getGetResumeAlertesQueryKey,
  getListAlertesQueryKey,
  getListConventionsQueryKey,
  getGetAgendaQueryKey,
  getGetOptionsFiltresQueryKey,
} from "@workspace/api-client-react";
import type { Convention } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useRef, useState } from "react";
import { api, canEditConvention, errorMessage, isNetworkError, useAuth, type ApiError } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { SuiviFinancierEditor, parseMontant, versApi } from "@/components/suivi-financier-editor";
import type { FieldErrors } from "react-hook-form";
import { AvancementPhysiqueVolet, dateCalendaireValide, natureAvancementEligible, parseTaux } from "@/components/avancement-physique-volet";
import { SituationVersementsVolet, versApiVersements } from "@/components/situation-versements-volet";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { 
  Form, 
  FormControl, 
  FormField, 
  FormItem, 
  FormLabel, 
  FormMessage 
} from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useReferenceData } from "@/hooks/use-reference-data";
import { calculerEcheance } from "@/lib/echeances";
import { AlerteBadge } from "@/components/alerte-badge";
import { ArrowLeft, AlertTriangle, Save, Trash2, Info, Wallet, RefreshCw, WifiOff } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { conventionDetailSchema, type ConventionDetailInput, type ConventionDetailValues } from "@/lib/convention-detail-schema";
import { ConventionDetailFinancialFields } from "@/components/convention-detail-financial-fields";
import { ConventionDetailIdentification } from "@/components/convention-detail-identification";
import { ConventionDetailMonitoringFields } from "@/components/convention-detail-monitoring-fields";
import { ConventionConflictDialog } from "@/components/convention-conflict-dialog";
import {
  changedFieldsSince,
  conflictingFields,
  draftValuesFromConvention,
  type DraftField,
} from "@/lib/convention-detail-draft";

function collecterMessages(erreur: unknown): string[] {
  if (!erreur || typeof erreur !== "object") return [];
  const e = erreur as { message?: unknown; types?: Record<string, unknown> };
  const propres = typeof e.message === "string" && e.message ? [e.message] : [];
  return [...propres, ...Object.entries(erreur).filter(([k]) => k !== "message" && k !== "ref" && k !== "type").flatMap(([, v]) => collecterMessages(v))];
}

export default function ConventionDetail() {
  const params = useParams();
  const id = parseInt(params.id || "0", 10);
  return <ConventionDetailEditor key={id} id={id} />;
}

function ConventionDetailEditor({ id }: { id: number }) {
  const [, setLocation] = useLocation();
  const navigateToList = () => setLocation(`/conventions${window.location.search}`, {
    state: { conventionList: window.history.state?.conventionList },
  });
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadsEnCours, setUploadsEnCours] = useState(0);
  const [writeConflict, setWriteConflict] = useState(false);
  const [conflictDialogOpen, setConflictDialogOpen] = useState(false);
  const [conflictChoices, setConflictChoices] = useState<Partial<Record<DraftField, "draft" | "server">>>({});
  const [formRecordId, setFormRecordId] = useState<number | null>(null);
  const [baseConvention, setBaseConvention] = useState<Convention | null>(null);
  const [baseValues, setBaseValues] = useState<ConventionDetailInput | null>(null);
  const { user } = useAuth();
  const reference = useReferenceData();

  const { data: fetchedConvention, isLoading, isFetching, isError, error, refetch } = useGetConvention(id, {
    query: {
      enabled: !!id,
      queryKey: getGetConventionQueryKey(id)
    }
  });

  const newerConvention = fetchedConvention && baseConvention && fetchedConvention.version > baseConvention.version
    ? fetchedConvention : null;
  const convention = newerConvention ?? baseConvention ?? fetchedConvention;
  const hasConflict = writeConflict || !!newerConvention;
  const canEdit = !!user && !!convention && canEditConvention(user, convention);

  const form = useForm<ConventionDetailInput, unknown, ConventionDetailValues>({
    resolver: zodResolver(conventionDetailSchema),
    defaultValues: {
      nomConvention: "",
      natureFonds: null,
    }
  });
  const rattachementChoisi = form.watch("rattachement");
  // React Hook Form doit observer dirtyFields pour que keepDirtyValues fonctionne.
  const champsModifies = form.formState.dirtyFields;
  const hasDraft = form.formState.isDirty;
  const [nature, dateVisa, dernierComite, frequenceReunions] =
    form.watch(["nature", "dateVisa", "dernierComite", "frequenceReunions"]);
  const calculTheorique = canEdit
    ? calculerEcheance({ nature, dateVisa, dernierComite, frequenceReunions })
    : null;
  const sourcesModifiees = !!(
    champsModifies.dernierComite ||
    (dernierComite
      ? champsModifies.frequenceReunions
      : champsModifies.nature || champsModifies.dateVisa)
  );
  const dateEnregistree = convention?.prochaineEcheance?.split("T")[0] ?? null;
  const dateHistoriqueManuelle = !!(
    calculTheorique && dateEnregistree &&
    dateEnregistree !== calculTheorique.date && !sourcesModifiees
  );
  const echeanceCalculee = dateHistoriqueManuelle ? null : calculTheorique;
  const derniereEcheanceAutomatique = useRef<string | null>(null);
  const brouillonEcheanceManuelle = useRef<string | null | undefined>(undefined);
  const etaitHistorique = useRef(false);
  const idEcheanceAutomatique = useRef<number | null>(null);

  // Chaque nouvelle version serveur actualise les champs non modifiés, mais
  // conserve les saisies en cours lors d'un renommage du référentiel.
  useEffect(() => {
    if (!fetchedConvention) return;
    if (!baseConvention) {
      const values = draftValuesFromConvention(fetchedConvention);
      setBaseConvention(fetchedConvention);
      setBaseValues(values);
      form.reset(values);
      setFormRecordId(id);
      return;
    }
    if (fetchedConvention.version <= baseConvention.version) return;
    if (hasDraft) {
      setWriteConflict(true);
      setConflictChoices({});
      setDeleteDialogOpen(false);
      return;
    }
    const values = draftValuesFromConvention(fetchedConvention);
    setBaseConvention(fetchedConvention);
    setBaseValues(values);
    form.reset(values);
    setWriteConflict(false);
  }, [fetchedConvention, baseConvention, hasDraft, form, id]);

  useEffect(() => {
    if (idEcheanceAutomatique.current !== id) {
      idEcheanceAutomatique.current = id;
      derniereEcheanceAutomatique.current = null;
      brouillonEcheanceManuelle.current = undefined;
      etaitHistorique.current = false;
    }
    if (!canEdit || !convention || formRecordId !== id) return;
    const ancienneDateAutomatique = derniereEcheanceAutomatique.current;
    if (dateHistoriqueManuelle) {
      if (ancienneDateAutomatique && form.getValues("prochaineEcheance") === ancienneDateAutomatique) {
        const dateARestaurer = brouillonEcheanceManuelle.current === undefined
          ? dateEnregistree : brouillonEcheanceManuelle.current;
        form.setValue("prochaineEcheance", dateARestaurer, { shouldDirty: true });
      }
      derniereEcheanceAutomatique.current = null;
      brouillonEcheanceManuelle.current = undefined;
      etaitHistorique.current = true;
      return;
    }
    if (echeanceCalculee) {
      if (etaitHistorique.current && brouillonEcheanceManuelle.current === undefined) {
        brouillonEcheanceManuelle.current = form.getValues("prochaineEcheance") ?? null;
      }
      if (form.getValues("prochaineEcheance") !== echeanceCalculee.date) {
        form.setValue("prochaineEcheance", echeanceCalculee.date, { shouldDirty: true });
      }
      derniereEcheanceAutomatique.current = echeanceCalculee.date;
      etaitHistorique.current = false;
    } else if (ancienneDateAutomatique && form.getValues("prochaineEcheance") === ancienneDateAutomatique) {
      form.setValue("prochaineEcheance", brouillonEcheanceManuelle.current ?? null, { shouldDirty: true });
      derniereEcheanceAutomatique.current = null;
      brouillonEcheanceManuelle.current = undefined;
      etaitHistorique.current = false;
    }
  }, [canEdit, convention?.id, dateEnregistree, dateHistoriqueManuelle, echeanceCalculee?.date, form, formRecordId, id]);

  const latestValues = newerConvention ? draftValuesFromConvention(newerConvention) : null;
  const conflictingDraftFields = baseValues && latestValues
    ? conflictingFields(baseValues, latestValues, form.getValues())
    : [];

  const resumeDraft = () => {
    if (!newerConvention || !latestValues || !baseValues || uploadsEnCours > 0) return;
    const draftValues = form.getValues();
    const changedFields = changedFieldsSince(baseValues, draftValues);
    const fieldsInConflict = conflictingFields(baseValues, latestValues, draftValues);
    const preservedValues = changedFields
      .filter(field => !fieldsInConflict.includes(field) || conflictChoices[field] === "draft")
      .map(field => {
        const value = field === "documentsRetires"
          ? (draftValues.documentsRetires ?? []).filter(objectPath =>
              (newerConvention.documents ?? []).some(document => document.objectPath === objectPath))
          : draftValues[field];
        return [field, value] as const;
      });

    const serverValues = draftValuesFromConvention(newerConvention);
    setBaseConvention(newerConvention);
    setBaseValues(serverValues);
    form.reset(serverValues);
    for (const [field, value] of preservedValues) {
      if (JSON.stringify(serverValues[field]) !== JSON.stringify(value)) {
        form.setValue(field, value as never, { shouldDirty: true });
      }
    }
    setWriteConflict(false);
    setConflictChoices({});
    setConflictDialogOpen(false);
  };

  const onSubmit = async (data: ConventionDetailValues) => {
    if (!canEdit || !baseConvention || hasConflict) return;
    if (isFetching || uploadsEnCours > 0) return; // attendre la version et les fichiers
    if (!reference.data) {
      toast({ variant: "destructive", title: "Référentiel indisponible", description: "Réessayez avant d’enregistrer." }); return;
    }
    // Nettoyer les chaines vides en null pour l'API
    const cleanData = Object.fromEntries(
      Object.entries(data).map(([k, v]) => [k, v === "" ? null : v])
    ) as Record<string, unknown>;
    cleanData.suiviFinancier = versApi(data.suiviFinancier);
    if (form.getFieldState("situationVersements").isDirty) {
      cleanData.situationVersements = versApiVersements(data.situationVersements);
    } else {
      delete cleanData.situationVersements;
    }
    if (echeanceCalculee) cleanData.prochaineEcheance = echeanceCalculee.date;
    delete cleanData.avancementPhysiqueAjoute;
    const av = data.avancementPhysiqueAjoute;
    if (av) {
      const taux = parseTaux(av.taux);
      if (!natureAvancementEligible(data.nature) || taux === null || !dateCalendaireValide(av.dateConstat)) return;
      const commentaire = av.commentaire.trim();
      cleanData.avancementPhysiqueAjoute = { dateConstat: av.dateConstat, taux, commentaire: commentaire || null };
    }

    setSaving(true);
    try {
        const updatedConvention = await api<Convention>(`/conventions/${id}`, {
          method: "PATCH",
          body: JSON.stringify({ ...cleanData, version: baseConvention.version }),
        });
        const cachedConvention = queryClient.getQueryData<Convention>(getGetConventionQueryKey(id));
        if (!cachedConvention || cachedConvention.version <= updatedConvention.version) {
          queryClient.setQueryData(getGetConventionQueryKey(id), updatedConvention);
        }
        const savedValues = draftValuesFromConvention(updatedConvention);
        setBaseConvention(updatedConvention);
        setBaseValues(savedValues);
        form.reset(savedValues);
        setWriteConflict(false);
        toast({
          title: "Convention mise à jour",
          description: "Les modifications ont été enregistrées avec succès.",
        });
        // On invalide les requetes du TDB car les dates de comites impactent les alertes
        queryClient.invalidateQueries({ queryKey: getGetResumeAlertesQueryKey() });
        queryClient.invalidateQueries({ queryKey: getListAlertesQueryKey() });
        queryClient.invalidateQueries({ queryKey: getListConventionsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetAgendaQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetOptionsFiltresQueryKey() });
      } catch (error) {
        if ((error as ApiError).status === 409 || (error as ApiError).status === 404) {
          setWriteConflict(true);
          setConflictDialogOpen(false);
          void refetch();
        }
        toast({
          variant: "destructive",
          title: "Erreur",
          description: errorMessage(error),
        });
      } finally { setSaving(false); }
  };

  const onInvalid = (erreurs: FieldErrors<ConventionDetailInput>) => {
    if (Object.keys(erreurs).every((cle) => cle === "situationVersements")) {
      document.getElementById("situation-versements")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } else if (Object.keys(erreurs).every((cle) => cle === "suiviFinancier")) {
      document.getElementById("suivi-financier")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } else if (Object.keys(erreurs).every((cle) => cle === "avancementPhysiqueAjoute")) {
      document.getElementById(natureAvancementEligible(form.getValues("nature")) ? "avancement-physique" : "avancement-physique-alerte")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    toast({ variant: "destructive", title: "Formulaire incomplet", description: "Corrigez les champs signalés avant d’enregistrer." });
  };

  const handleDelete = async () => {
    if (isDeleting || !canEdit || !baseConvention || hasConflict) return;
    setIsDeleting(true);
    try {
        await api<void>(`/conventions/${id}?version=${encodeURIComponent(String(baseConvention.version))}`, { method: "DELETE" });
        toast({
          title: "Convention supprimée",
        });
        queryClient.invalidateQueries({ queryKey: getGetResumeAlertesQueryKey() });
        queryClient.invalidateQueries({ queryKey: getListAlertesQueryKey() });
        queryClient.invalidateQueries({ queryKey: getListConventionsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetAgendaQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetOptionsFiltresQueryKey() });
        queryClient.removeQueries({ queryKey: getGetConventionQueryKey(id) });
        setDeleteDialogOpen(false);
        navigateToList();
      } catch (error) {
        if ((error as ApiError).status === 409 || (error as ApiError).status === 404) {
          setWriteConflict(true);
          setDeleteDialogOpen(false);
          void refetch();
        }
        toast({
          variant: "destructive",
          title: "Erreur",
          description: errorMessage(error),
        });
      } finally { setIsDeleting(false); }
  };

  if (isLoading || (!isError && !!convention && formRecordId !== id)) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-32" />
        <Skeleton className="h-32 w-full" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Skeleton className="h-[400px] w-full" />
          <Skeleton className="h-[400px] w-full" />
        </div>
      </div>
    );
  }

  // Une panne réseau ne doit pas être présentée comme une convention absente :
  // seul un 404 signifie réellement que la fiche n'existe pas.
  const errorStatus = (error as { status?: number } | null)?.status;
  if (!convention || (isError && [401, 403, 404].includes(errorStatus ?? 0))) {
    const statut = errorStatus;
    const introuvable = statut === 404 || (!isError && !convention);
    const networkFailure = isNetworkError(error);

    return (
      <div className="space-y-6">
        <Button variant="ghost" onClick={navigateToList} className="gap-2">
          <ArrowLeft className="w-4 h-4" />
          Retour à la liste
        </Button>
        <Card className="border-destructive/30 bg-destructive/5">
          <CardContent className="p-6">
            <div className="flex items-start gap-3">
              {introuvable ? (
                <Info className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
              ) : networkFailure ? (
                <WifiOff className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
              )}
              <div className="flex-1">
                <p className="font-semibold text-destructive">
                  {introuvable
                    ? "Cette convention est introuvable."
                    : "La convention n’a pas pu être chargée."}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {introuvable
                    ? "Elle a peut-être été supprimée, ou le lien utilisé n’est plus valide."
                    : errorMessage(error)}
                </p>
                {!introuvable && (
                  <Button variant="outline" size="sm" className="mt-3" onClick={() => void refetch()}>
                    <RefreshCw className="w-4 h-4 mr-2" />
                    Réessayer
                  </Button>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const currentDraftValues = form.getValues();
  const dialogLatestValues = latestValues ?? baseValues ?? currentDraftValues;

  return (
    <div className="space-y-6 pb-20 animate-in fade-in duration-300">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" aria-label="Retour à la liste" onClick={navigateToList} className="rounded-full">
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <h1 className="text-2xl font-bold">Fiche Convention</h1>
        <div className="ml-auto flex items-center gap-3 flex-wrap justify-end">
          <AlerteBadge alerte={convention.alerte} className="text-base px-3 py-1 mr-4" />
          {canEdit && <>
          <Button variant="destructive" size="sm" onClick={() => setDeleteDialogOpen(true)} disabled={isDeleting || hasConflict}>
            <Trash2 className="w-4 h-4 mr-2" />
            Supprimer
          </Button>
           <Button onClick={form.handleSubmit(onSubmit, onInvalid)} disabled={saving || uploadsEnCours > 0 || isFetching || !reference.data || hasConflict}>
            <Save className="w-4 h-4 mr-2" />
            {saving ? "Enregistrement..." : "Enregistrer"}
          </Button>
          </>}
        </div>
      </div>
      {!canEdit && <div className="rounded-lg border border-primary/20 bg-accent/50 p-4 text-sm text-primary">Consultation uniquement : cette convention est hors de votre périmètre de modification.</div>}
       {hasConflict && (
         <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 flex flex-wrap items-center justify-between gap-3">
           <span className="text-sm text-destructive">
             {newerConvention
               ? "Une version plus récente existe. Votre brouillon est conservé et doit être comparé avant de continuer."
               : "La version du serveur doit être vérifiée. Votre brouillon reste conservé."}
           </span>
           <Button
             variant="outline"
             size="sm"
             disabled={isFetching || uploadsEnCours > 0}
             onClick={() => newerConvention ? setConflictDialogOpen(true) : void refetch()}
           >
             {newerConvention ? "Comparer les versions" : "Récupérer la version actuelle"}
           </Button>
         </div>
       )}
       {isError && convention && ![401, 403, 404].includes(errorStatus ?? 0) && (
         <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
           La dernière version n’a pas pu être vérifiée. Votre fiche et votre brouillon restent affichés.
           <Button variant="outline" size="sm" className="ms-3" onClick={() => void refetch()}>Réessayer</Button>
         </div>
       )}

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit, onInvalid)} className="space-y-6">
          <fieldset disabled={!canEdit || saving || hasConflict} className="space-y-6 min-w-0">
          
          {/* Titre Principal Large */}
          <Card className="border-t-4 border-t-primary shadow-md bg-card">
            <CardContent className="pt-6">
              <FormField
                control={form.control}
                name="nomConvention"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-sm font-bold uppercase tracking-wider text-primary">Intitulé de la convention (arabe)</FormLabel>
                    <FormControl>
                      <Textarea 
                        {...field} 
                        dir="auto"
                        className="text-base font-normal min-h-[100px] leading-normal bg-accent/10 border-accent resize-y"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="objetConventionFr"
                render={({ field }) => (
                  <FormItem className="mt-5">
                    <FormLabel className="text-sm font-bold uppercase tracking-wider text-primary">Intitulé de la convention (français) *</FormLabel>
                    <FormControl>
                      <Textarea
                        {...field}
                        required
                        value={field.value || ""}
                        dir="auto"
                        placeholder="Saisir l'objet de la convention en français"
                        className="text-base font-normal min-h-[80px] leading-normal resize-y"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            
            {/* Colonne Gauche */}
            <div className="space-y-6">
              <ConventionDetailIdentification
                form={form}
                rattachementChoisi={rattachementChoisi}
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
              onUploadingChange={active => setUploadsEnCours(count => count + (active ? 1 : -1))}
            />
          </div>
          <Card id="suivi-financier" className="shadow-sm scroll-mt-6">
            <CardHeader className="bg-muted/30 pb-4">
              <CardTitle className="flex items-center gap-2 text-lg">
                <Wallet className="w-5 h-5 text-secondary" />
                Montage financier
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-6">
              <FormField control={form.control} name="suiviFinancier" render={({ field }) => (
                <SuiviFinancierEditor
                  value={field.value ?? { annees: [], lignes: [] }}
                  onChange={(v) => form.setValue("suiviFinancier", v, { shouldDirty: true, shouldValidate: form.formState.isSubmitted })}
                  partenairesEligibles={form.watch("partenaires") ?? []}
                   readOnly={!canEdit || hasConflict}
                  erreurs={[...new Set(collecterMessages(form.formState.errors.suiviFinancier))]}
                />
              )} />
            </CardContent>
          </Card>
          <FormField control={form.control} name="situationVersements" render={({ field }) => (
            <SituationVersementsVolet
              value={field.value ?? []}
              onChange={(v) => form.setValue("situationVersements", v, { shouldDirty: true, shouldValidate: form.formState.isSubmitted })}
              partenaires={form.watch("partenaires") ?? []}
              contributionsPartenaires={form.watch("suiviFinancier")?.lignes ?? []}
              contributionRegion={form.watch("contributionRegion")}
               readOnly={!canEdit || hasConflict}
              erreurs={[...new Set(collecterMessages(form.formState.errors.situationVersements))]}
            />
          )} />
          {natureAvancementEligible(nature) ? (
            <FormField control={form.control} name="avancementPhysiqueAjoute" render={({ field }) => {
              const e = form.formState.errors.avancementPhysiqueAjoute as Record<string, { message?: string }> | undefined;
              return (
                <AvancementPhysiqueVolet
                  historique={convention.avancementPhysiqueHistorique ?? []}
                  brouillon={canEdit ? field.value ?? null : null}
                  onChange={(v) => form.setValue("avancementPhysiqueAjoute", v, { shouldDirty: true, shouldValidate: form.formState.isSubmitted })}
                   readOnly={!canEdit || hasConflict}
                  erreurs={{ dateConstat: e?.dateConstat?.message, taux: e?.taux?.message, commentaire: e?.commentaire?.message }}
                />
              );
            }} />
          ) : canEdit && form.watch("avancementPhysiqueAjoute") ? (
            <div id="avancement-physique-alerte" role="alert" className="scroll-mt-6 rounded-lg border border-destructive/30 bg-destructive/5 p-4 flex flex-wrap items-center justify-between gap-3">
              <span className="flex items-start gap-2 text-sm text-destructive"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />Un constat d'avancement physique non enregistré est en attente, mais la nature du projet ne le permet plus. Annulez-le ou rétablissez la nature Infrastructure ou Prestations pour enregistrer.</span>
              <Button type="button" variant="outline" size="sm" data-testid="button-annuler-avancement-ineligible" onClick={() => form.setValue("avancementPhysiqueAjoute", null, { shouldDirty: true, shouldValidate: form.formState.isSubmitted })}>Annuler le constat en attente</Button>
            </div>
          ) : null}
          </fieldset>
          {canEdit && (
            <div className="flex flex-wrap justify-end gap-3 border-t border-border pt-5">
              <Button
                type="button"
                variant="destructive"
                onClick={() => setDeleteDialogOpen(true)}
                disabled={isDeleting || hasConflict}
              >
                <Trash2 className="w-4 h-4 mr-2" />
                Supprimer
              </Button>
              <Button
                type="submit"
                disabled={saving || uploadsEnCours > 0 || isFetching || !reference.data || hasConflict}
              >
                <Save className="w-4 h-4 mr-2" />
                {saving ? "Enregistrement..." : "Enregistrer"}
              </Button>
            </div>
          )}
        </form>
      </Form>
      <AlertDialog
        open={deleteDialogOpen}
        onOpenChange={(open) => {
           if (!isDeleting && !hasConflict) setDeleteDialogOpen(open);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer cette convention ?</AlertDialogTitle>
            <AlertDialogDescription>
              La convention « {convention.nomConvention} » sera retirée du suivi. La fiche ne sera plus visible, mais une trace restera dans le journal d'administration.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Annuler</AlertDialogCancel>
            <Button type="button" variant="destructive" onClick={handleDelete} disabled={isDeleting || hasConflict}>
              {isDeleting ? "Suppression..." : "Supprimer la convention"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <ConventionConflictDialog
        open={conflictDialogOpen}
        conflicts={conflictingDraftFields}
        draft={currentDraftValues}
        latest={dialogLatestValues}
        choices={conflictChoices}
        disabled={!newerConvention || saving || uploadsEnCours > 0}
        onOpenChange={setConflictDialogOpen}
        onChoice={(field, choice) => setConflictChoices(current => ({ ...current, [field]: choice }))}
        onContinue={resumeDraft}
      />
    </div>
  );
}
