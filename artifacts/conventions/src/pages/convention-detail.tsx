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
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useEffect, useRef, useState } from "react";
import { api, canEditConvention, errorMessage, useAuth, type ApiError } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { DocumentHistoryField } from "@/components/document-history-field";
import { SearchableOptionSelect } from "@/components/searchable-option-select";
import { SuiviFinancierEditor, parseMontant, versApi, versBrouillon } from "@/components/suivi-financier-editor";
import { MontantInput } from "@/components/montant-input";
import type { FieldErrors } from "react-hook-form";
import { AvancementPhysiqueVolet, COMMENTAIRE_MAX, dateCalendaireValide, natureAvancementEligible, parseTaux } from "@/components/avancement-physique-volet";
import { SituationVersementsVolet, erreursVersements, versApiVersements, versBrouillonVersements } from "@/components/situation-versements-volet";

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
import { RattachementSelect, ServiceSelect } from "@/components/organisation-selects";
import {
  estCommune,
  estProvincePrefecture,
  MaitriseOuvrageSelect,
} from "@/components/maitrise-ouvrage-select";
import { useReferenceData } from "@/hooks/use-reference-data";
import { calculerEcheance } from "@/lib/echeances";
import {
  INITIATEUR_OPTIONS,
  STATUT_CONVENTION_INITIAL_OPTIONS,
  STATUT_CONVENTION_RETIREE,
} from "@/lib/convention-options";
import { AlerteBadge } from "@/components/alerte-badge";
import { ArrowLeft, AlertTriangle, Save, Trash2, CalendarIcon, FileText, Info, Building, Wallet, RefreshCw, WifiOff } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { format } from "date-fns";

// Un champ montant vidé doit repartir à NULL, pas à 0 : z.coerce.number()
// convertit "" en 0, ce qui enregistrerait un budget nul au lieu d'effacer
// l'information.
const montantOptionnel = z.union([z.string(), z.number(), z.null()])
  .transform((valeur) => (valeur === "" || valeur === null ? null : valeur))
  .pipe(z.coerce.number<string | number | null>().nonnegative().nullable())
  .optional();

const conventionSchema = z.object({
  nomConvention: z.string().min(1, "Le nom est requis"),
  objetConventionFr: z.string().nullable().optional(),
  rattachement: z.string().nullable().optional(),
  responsableProjet: z.string().nullable().optional(),
  typeSession: z.enum(["Ordinaire", "Extraordinaire"]).nullable().optional(),
  session: z.string().min(1, "La date de session est obligatoire"),
  dateVisa: z.string().nullable().optional(),
  statutConvention: z.string().nullable().optional(),
  decision: z.string().nullable().optional(),
  competence: z.string().nullable().optional(),
  nature: z.string().nullable().optional(),
  initiateur: z.string().nullable().optional(),
  secteur: z.string().nullable().optional(),
  presidenceComite: z.string().nullable().optional(),
  membresComite: z.string().nullable().optional(),
  frequenceReunions: z.string().nullable().optional(),
  dernierComite: z.string().nullable().optional(),
  dernierComiteNote: z.string().nullable().optional(),
  prochaineEcheance: z.string().nullable().optional(),
  prochaineEcheanceNote: z.string().nullable().optional(),
  pv: z.string().nullable().optional(),
  enveloppeBudgetaire: montantOptionnel,
  contributionRegion: montantOptionnel,
  natureFonds: z.string().nullable().optional(),
  porteurProjet: z.string().nullable().optional(),
  maitriseOuvrage: z.array(z.string()).nullable().optional(),
  maitriseOuvrageDeleguee: z.array(z.string()).nullable().optional(),
  partenaires: z.array(z.string()).nullable().optional(),
  provincesPrefectures: z.array(z.string()).nullable().optional(),
  communes: z.array(z.string()).nullable().optional(),
  documentConvention: z.string().nullable().optional(),
  documentsAjoutes: z.array(z.object({
    objectPath: z.string(),
    name: z.string(),
    type: z.enum(["convention", "avenant", "pv"]),
    datePvComite: z.string().nullable().optional(),
  })).max(50).default([]),
  documentsRetires: z.array(z.string()).max(500).default([]),
  commentaires: z.string().nullable().optional(),
  suiviFinancier: z.object({
    annees: z.array(z.number()).max(301),
    lignes: z.array(z.object({ partenaire: z.string(), montants: z.record(z.string(), z.string()) })).max(500),
  }).default({ annees: [], lignes: [] }),
  situationVersements: z.array(z.object({
    annee: z.number(),
    partenaire: z.string(),
    tranches: z.array(z.object({
      montant: z.string(),
      dateVersement: z.string(),
    })).max(100),
  })).max(301).default([]),
  avancementPhysiqueAjoute: z.object({
    dateConstat: z.string(),
    taux: z.string(),
    commentaire: z.string(),
  }).nullable().default(null),
}).superRefine((valeurs, contexte) => {
  for (const message of erreursVersements(valeurs.situationVersements)) {
    contexte.addIssue({ code: "custom", path: ["situationVersements"], message });
  }
  const av = valeurs.avancementPhysiqueAjoute;
  if (av) {
    if (!natureAvancementEligible(valeurs.nature)) contexte.addIssue({ code: "custom", path: ["avancementPhysiqueAjoute", "racine"], message: "Un constat d'avancement physique est en attente alors que la nature du projet ne le permet plus : annulez-le ou rétablissez la nature." });
    if (!dateCalendaireValide(av.dateConstat)) contexte.addIssue({ code: "custom", path: ["avancementPhysiqueAjoute", "dateConstat"], message: "Saisissez une date de constat valide." });
    if (!av.taux.trim()) contexte.addIssue({ code: "custom", path: ["avancementPhysiqueAjoute", "taux"], message: "Le taux est requis." });
    else if (parseTaux(av.taux) === null) contexte.addIssue({ code: "custom", path: ["avancementPhysiqueAjoute", "taux"], message: "Taux entre 0 et 100, 2 décimales maximum." });
    if (av.commentaire.length > COMMENTAIRE_MAX) contexte.addIssue({ code: "custom", path: ["avancementPhysiqueAjoute", "commentaire"], message: `Commentaire limité à ${COMMENTAIRE_MAX} caractères.` });
  }
  const suivi = valeurs.suiviFinancier;
  const erreur = (message: string) => contexte.addIssue({ code: "custom", path: ["suiviFinancier"], message });
  if (suivi.annees.some((a) => !Number.isInteger(a) || a < 1900 || a > 2200)) erreur("Les années doivent être des entiers entre 1900 et 2200.");
  if (new Set(suivi.annees).size !== suivi.annees.length) erreur("Une année est présente plusieurs fois.");
  const eligibles = valeurs.partenaires ?? [];
  const vus = new Set<string>();
  suivi.lignes.forEach((ligne) => {
    if (!ligne.partenaire) erreur("Une ligne n'a pas de partenaire.");
    else if (!eligibles.includes(ligne.partenaire)) erreur(`« ${ligne.partenaire} » ne figure plus parmi les partenaires de la fiche : réaffectez ou retirez la ligne.`);
    if (ligne.partenaire && vus.has(ligne.partenaire)) erreur(`« ${ligne.partenaire} » apparaît sur plusieurs lignes.`);
    vus.add(ligne.partenaire);
    for (const annee of suivi.annees) {
      const brut = (ligne.montants[String(annee)] ?? "").trim();
      if (brut && parseMontant(brut) === null) erreur(`Montant invalide pour « ${ligne.partenaire || "ligne sans partenaire"} » en ${annee} (positif ou nul, 2 décimales, 9 999 999 999 999,99 maximum).`);
    }
  });
  if (valeurs.enveloppeBudgetaire != null && valeurs.contributionRegion != null &&
      valeurs.contributionRegion > valeurs.enveloppeBudgetaire) {
    contexte.addIssue({
      code: "custom",
      path: ["contributionRegion"],
      message: "La contribution de la Région ne peut pas dépasser l'enveloppe budgétaire.",
    });
  }
});

type FormInput = z.input<typeof conventionSchema>;
type FormValues = z.output<typeof conventionSchema>;

// Les anciennes réponses peuvent encore contenir une chaîne libre. Ne jamais la
// découper : elle doit rester une valeur historique unique jusqu'à retrait explicite.
function valeursMO(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  return typeof value === "string" && value.length ? [value] : [];
}

function collecterMessages(erreur: unknown): string[] {
  if (!erreur || typeof erreur !== "object") return [];
  const e = erreur as { message?: unknown; types?: Record<string, unknown> };
  const propres = typeof e.message === "string" && e.message ? [e.message] : [];
  return [...propres, ...Object.entries(erreur).filter(([k]) => k !== "message" && k !== "ref" && k !== "type").flatMap(([, v]) => collecterMessages(v))];
}

export default function ConventionDetail() {
  const params = useParams();
  const id = parseInt(params.id || "0", 10);
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadsEnCours, setUploadsEnCours] = useState(0);
  const [conflict, setConflict] = useState("");
  const [formRecordId, setFormRecordId] = useState<number | null>(null);
  const { user } = useAuth();
  const reference = useReferenceData();

  const { data: convention, isLoading, isFetching, isError, error, refetch } = useGetConvention(id, {
    query: {
      enabled: !!id,
      queryKey: getGetConventionQueryKey(id)
    }
  });

  const canEdit = !!user && !!convention && canEditConvention(user, convention);

  const form = useForm<FormInput, unknown, FormValues>({
    resolver: zodResolver(conventionSchema),
    defaultValues: {
      nomConvention: "",
      natureFonds: null,
    }
  });
  const rattachementChoisi = form.watch("rattachement");
  // React Hook Form doit observer dirtyFields pour que keepDirtyValues fonctionne.
  const champsModifies = form.formState.dirtyFields;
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
  const initializedId = useRef<number | null>(null);
  useEffect(() => {
    if (convention) {
      const sameRecord = initializedId.current === id;
      initializedId.current = id;
      form.reset({
        nomConvention: convention.nomConvention,
        objetConventionFr: convention.objetConventionFr,
        rattachement: convention.rattachement,
        responsableProjet: convention.responsableProjet,
        typeSession: convention.typeSession,
        session: convention.session?.split("T")[0] || "",
        dateVisa: convention.dateVisa?.split('T')[0] || null, // Handle dates from API if needed
        statutConvention: convention.statutConvention,
        decision: convention.decision,
        competence: convention.competence,
        nature: convention.nature,
        initiateur: convention.initiateur ?? null,
        secteur: convention.secteur ?? null,
        presidenceComite: convention.presidenceComite,
        membresComite: convention.membresComite,
        frequenceReunions: convention.frequenceReunions,
        dernierComite: convention.dernierComite?.split('T')[0] || null,
        dernierComiteNote: convention.dernierComiteNote,
        prochaineEcheance: convention.prochaineEcheance?.split('T')[0] || null,
        prochaineEcheanceNote: convention.prochaineEcheanceNote,
        pv: convention.pv,
        enveloppeBudgetaire: convention.enveloppeBudgetaire,
        contributionRegion: convention.contributionRegion,
        natureFonds: convention.natureFonds ?? null,
        porteurProjet: convention.porteurProjet ?? null,
        maitriseOuvrage: valeursMO(convention.maitriseOuvrage),
        maitriseOuvrageDeleguee: valeursMO(convention.maitriseOuvrageDeleguee),
        partenaires: valeursMO(convention.partenaires),
        provincesPrefectures: valeursMO(convention.provincesPrefectures),
        communes: valeursMO(convention.communes),
        documentConvention: convention.documentConvention,
        documentsAjoutes: [],
        documentsRetires: [],
        commentaires: convention.commentaires,
        suiviFinancier: versBrouillon(convention.suiviFinancier),
        situationVersements: versBrouillonVersements(convention.situationVersements),
        avancementPhysiqueAjoute: null,
      }, { keepDirtyValues: sameRecord });
      setFormRecordId(id);
    }
  }, [convention, id, form]);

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

  const onSubmit = async (data: FormValues) => {
    if (!canEdit || !convention) return;
    if (isFetching || uploadsEnCours > 0) return; // attendre la version et les fichiers
    if (!reference.data) {
      toast({ variant: "destructive", title: "Référentiel indisponible", description: "Réessayez avant d’enregistrer." }); return;
    }
    // Nettoyer les chaines vides en null pour l'API
    const cleanData = Object.fromEntries(
      Object.entries(data).map(([k, v]) => [k, v === "" ? null : v])
    ) as Record<string, unknown>;
    cleanData.suiviFinancier = versApi(data.suiviFinancier);
    cleanData.situationVersements = versApiVersements(data.situationVersements);
    if (echeanceCalculee) cleanData.prochaineEcheance = echeanceCalculee.date;
    delete cleanData.avancementPhysiqueAjoute;
    const av = data.avancementPhysiqueAjoute;
    if (av) {
      const taux = parseTaux(av.taux);
      if (!natureAvancementEligible(data.nature) || taux === null || !dateCalendaireValide(av.dateConstat)) return;
      const commentaire = av.commentaire.trim();
      cleanData.avancementPhysiqueAjoute = { dateConstat: av.dateConstat, taux, commentaire: commentaire || null };
    }

    setSaving(true); setConflict("");
    try {
        const latest = queryClient.getQueryData<typeof convention>(getGetConventionQueryKey(id)) ?? convention;
        const updatedConvention = await api<typeof convention>(`/conventions/${id}`, { method: "PATCH", body: JSON.stringify({ ...cleanData, version: (latest as typeof convention & { version: number }).version }) });
        queryClient.setQueryData(getGetConventionQueryKey(id), updatedConvention);
        form.reset({
          ...data,
          documentsAjoutes: [],
          documentsRetires: [],
          avancementPhysiqueAjoute: null,
          pv: updatedConvention.pv,
          documentConvention: updatedConvention.documentConvention,
          prochaineEcheance: updatedConvention.prochaineEcheance?.split("T")[0] ?? null,
        });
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
        if ((error as ApiError).status === 409 || (error as ApiError).status === 404) setConflict("Cette convention a été modifiée ou supprimée depuis son ouverture. Actualisez la fiche avant de réessayer.");
        toast({
          variant: "destructive",
          title: "Erreur",
          description: errorMessage(error),
        });
      } finally { setSaving(false); }
  };

  const onInvalid = (erreurs: FieldErrors<FormInput>) => {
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
    if (isDeleting || !canEdit || !convention) return;
    setIsDeleting(true);
    setConflict("");
    try {
        await api<void>(`/conventions/${id}?version=${encodeURIComponent(String((convention as typeof convention & { version: number }).version))}`, { method: "DELETE" });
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
        setLocation("/conventions");
      } catch (error) {
        if ((error as ApiError).status === 409 || (error as ApiError).status === 404) { setConflict("Cette convention a été modifiée ou supprimée depuis son ouverture. Actualisez la fiche avant de réessayer."); setDeleteDialogOpen(false); }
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
  if (isError || !convention) {
    const statut = (error as { status?: number } | null)?.status;
    const introuvable = statut === 404 || (!isError && !convention);

    return (
      <div className="space-y-6">
        <Button variant="ghost" onClick={() => setLocation("/conventions")} className="gap-2">
          <ArrowLeft className="w-4 h-4" />
          Retour à la liste
        </Button>
        <Card className="border-destructive/30 bg-destructive/5">
          <CardContent className="p-6">
            <div className="flex items-start gap-3">
              {introuvable ? (
                <Info className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
              ) : (
                <WifiOff className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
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
                    : `La requête au serveur a échoué${statut ? ` (erreur ${statut})` : ""}. Vérifiez votre connexion, puis réessayez.`}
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

  return (
    <div className="space-y-6 pb-20 animate-in fade-in duration-300">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" onClick={() => setLocation("/conventions")} className="rounded-full">
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <h1 className="text-2xl font-bold">Fiche Convention</h1>
        <div className="ml-auto flex items-center gap-3 flex-wrap justify-end">
          <AlerteBadge alerte={convention.alerte} className="text-base px-3 py-1 mr-4" />
          {canEdit && <>
          <Button variant="destructive" size="sm" onClick={() => setDeleteDialogOpen(true)} disabled={isDeleting}>
            <Trash2 className="w-4 h-4 mr-2" />
            Supprimer
          </Button>
           <Button onClick={form.handleSubmit(onSubmit, onInvalid)} disabled={saving || uploadsEnCours > 0 || isFetching || !reference.data}>
            <Save className="w-4 h-4 mr-2" />
            {saving ? "Enregistrement..." : "Enregistrer"}
          </Button>
          </>}
        </div>
      </div>
      {!canEdit && <div className="rounded-lg border border-primary/20 bg-accent/50 p-4 text-sm text-primary">Consultation uniquement : cette convention est hors de votre périmètre de modification.</div>}
       {conflict && <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 flex flex-wrap items-center justify-between gap-3"><span className="text-sm text-destructive">{conflict}</span><Button variant="outline" size="sm" disabled={isFetching} onClick={async () => { const result = await refetch(); if (result.data) setConflict(""); }}>Actualiser la fiche</Button></div>}

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit, onInvalid)} className="space-y-6">
          <fieldset disabled={!canEdit || saving} className="space-y-6 min-w-0">
          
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
                    <FormLabel className="text-sm font-bold uppercase tracking-wider text-primary">Intitulé de la convention (français)</FormLabel>
                    <FormControl>
                      <Textarea
                        {...field}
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
              
              <Card className="shadow-sm">
                <CardHeader className="bg-muted/30 pb-4">
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <Info className="w-5 h-5 text-secondary" />
                    Identification
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-6 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <FormField control={form.control} name="statutConvention" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Statut</FormLabel>
                        <Select
                          value={field.value || "non-renseigne"}
                          onValueChange={(value) => field.onChange(value === "non-renseigne" ? null : value)}
                        >
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Choisir un statut" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="non-renseigne">Non renseigné</SelectItem>
                            {STATUT_CONVENTION_INITIAL_OPTIONS.map((statut) => (
                              <SelectItem key={statut} value={statut}>{statut}</SelectItem>
                            ))}
                            <SelectItem value="En cours">En cours d’exécution</SelectItem>
                            <SelectItem value="Arrivée à terme">Arrivée à terme</SelectItem>
                            <SelectItem value="Résiliée">Résiliée</SelectItem>
                            {field.value &&
                              ![
                                ...STATUT_CONVENTION_INITIAL_OPTIONS,
                                "non-renseigne",
                                "En cours",
                                "Arrivée à terme",
                                "Résiliée",
                              ].includes(field.value) && (
                                <SelectItem
                                  value={field.value}
                                  disabled={field.value === STATUT_CONVENTION_RETIREE}
                                >
                                  {field.value} (historique)
                                </SelectItem>
                              )}
                          </SelectContent>
                        </Select>
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="rattachement" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Rattachement</FormLabel>
                        <RattachementSelect
                          value={field.value}
                          onValueChange={(valeur) => {
                            field.onChange(valeur);
                            form.setValue("responsableProjet", null, { shouldDirty: true });
                          }}
                        />
                      </FormItem>
                    )} />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <FormField control={form.control} name="responsableProjet" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Responsable Projet</FormLabel>
                        <ServiceSelect
                          rattachement={rattachementChoisi}
                          value={field.value}
                          onValueChange={field.onChange}
                        />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="typeSession" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Type de la session</FormLabel>
                        <Select value={field.value || ""} onValueChange={field.onChange}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Choisir un type de session" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {field.value && !["Ordinaire", "Extraordinaire"].includes(field.value) && (
                              <SelectItem value={field.value}>{field.value} (historique)</SelectItem>
                            )}
                            <SelectItem value="Ordinaire">Ordinaire</SelectItem>
                            <SelectItem value="Extraordinaire">Extraordinaire</SelectItem>
                          </SelectContent>
                        </Select>
                      </FormItem>
                    )} />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <FormField control={form.control} name="session" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Session *</FormLabel>
                        <FormControl><Input type="date" {...field} value={field.value || ""} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="dateVisa" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Date de Visa</FormLabel>
                        <FormControl><Input type="date" {...field} value={field.value || ""} /></FormControl>
                      </FormItem>
                    )} />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <FormField control={form.control} name="competence" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Compétence</FormLabel>
                        <Select value={field.value || ""} onValueChange={field.onChange}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Choisir une compétence" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {field.value && !["Propre", "Partagée", "Transférée"].includes(field.value) && (
                              <SelectItem value={field.value}>{field.value} (historique)</SelectItem>
                            )}
                            <SelectItem value="Propre">Propre</SelectItem>
                            <SelectItem value="Partagée">Partagée</SelectItem>
                            <SelectItem value="Transférée">Transférée</SelectItem>
                          </SelectContent>
                        </Select>
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="nature" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Objet</FormLabel>
                        <Select value={field.value || ""} onValueChange={field.onChange}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Choisir un objet" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {field.value && !["Infrastructure", "Coopération décentralisée", "Subventions", "Prestations"].includes(field.value) && (
                              <SelectItem value={field.value}>{field.value} (historique)</SelectItem>
                            )}
                            <SelectItem value="Infrastructure">Infrastructure</SelectItem>
                            <SelectItem value="Coopération décentralisée">Coopération décentralisée</SelectItem>
                            <SelectItem value="Subventions">Subventions</SelectItem>
                            <SelectItem value="Prestations">Prestations</SelectItem>
                          </SelectContent>
                        </Select>
                      </FormItem>
                    )} />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <FormField control={form.control} name="initiateur" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Initiateur</FormLabel>
                        <Select value={field.value || ""} onValueChange={field.onChange}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Choisir un initiateur" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {field.value && !INITIATEUR_OPTIONS.includes(field.value as typeof INITIATEUR_OPTIONS[number]) && (
                              <SelectItem value={field.value}>{field.value} (historique)</SelectItem>
                            )}
                            {INITIATEUR_OPTIONS.map((option) => <SelectItem key={option} value={option}>{option}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="secteur" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Secteur</FormLabel>
                        <SearchableOptionSelect
                          value={field.value}
                          onChange={field.onChange}
                          options={(reference.data?.secteurs ?? []).map(({ nom }) => nom)}
                          label="Secteur"
                          placeholder="Choisir un secteur"
                        />
                      </FormItem>
                    )} />
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <FormField control={form.control} name="provincesPrefectures" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Province(s) / préfecture(s)</FormLabel>
                        <MaitriseOuvrageSelect
                          label="localisation-provinces-prefectures"
                          intitule="provinces et préfectures"
                          filtrerOptions={estProvincePrefecture}
                          value={field.value}
                          onChange={field.onChange}
                        />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="communes" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Commune(s)</FormLabel>
                        <MaitriseOuvrageSelect
                          label="localisation-communes"
                          intitule="communes"
                          filtrerOptions={estCommune}
                          value={field.value}
                          onChange={field.onChange}
                        />
                      </FormItem>
                    )} />
                  </div>
                </CardContent>
              </Card>

              <Card className="shadow-sm">
                <CardHeader className="bg-muted/30 pb-4">
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <Wallet className="w-5 h-5 text-secondary" />
                    Budget & Maîtrise d'Ouvrage
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-6 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <FormField control={form.control} name="enveloppeBudgetaire" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Enveloppe budgétaire (MAD)</FormLabel>
                        <FormControl>
                          <MontantInput {...field} value={field.value ?? ""} placeholder="0,00" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="contributionRegion" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Contribution de la Région (MAD)</FormLabel>
                        <FormControl>
                          <MontantInput {...field} value={field.value ?? ""} placeholder="0,00" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                  </div>
                  <FormField control={form.control} name="natureFonds" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Nature des fonds</FormLabel>
                      <Select
                        value={field.value || "non-renseigne"}
                        onValueChange={(value) => field.onChange(value === "non-renseigne" ? null : value)}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Choisir une nature de fonds" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {field.value && !["Propres", "FEC", "Banque commerciale", "Contribution des partenaires", "Fonds internationaux"].includes(field.value) && (
                            <SelectItem value={field.value}>{field.value} (historique)</SelectItem>
                          )}
                          <SelectItem value="non-renseigne">Non renseignée</SelectItem>
                          <SelectItem value="Propres">Propres</SelectItem>
                          <SelectItem value="FEC">FEC</SelectItem>
                          <SelectItem value="Contribution des partenaires">Contribution des partenaires</SelectItem>
                          <SelectItem value="Fonds internationaux">Fonds internationaux</SelectItem>
                          <SelectItem value="Banque commerciale">Banque commerciale</SelectItem>
                        </SelectContent>
                      </Select>
                    </FormItem>
                  )} />
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <FormField control={form.control} name="partenaires" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Partenaires</FormLabel>
                        <MaitriseOuvrageSelect
                          label="partenaires"
                          intitule="partenaires signataires"
                          value={field.value}
                          onChange={field.onChange}
                        />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="porteurProjet" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Porteur du projet</FormLabel>
                        <MaitriseOuvrageSelect
                          label="porteur-de-projet"
                          intitule="porteur de projet"
                          multiple={false}
                          value={field.value}
                          onChange={field.onChange}
                        />
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="maitriseOuvrage" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Maîtrise d'ouvrage</FormLabel>
                         <MaitriseOuvrageSelect label="maitrise-ouvrage" value={field.value} onChange={field.onChange} />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="maitriseOuvrageDeleguee" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Maîtrise d'ouvrage déléguée</FormLabel>
                         <MaitriseOuvrageSelect label="maitrise-ouvrage-deleguee" value={field.value} onChange={field.onChange} />
                      </FormItem>
                    )} />
                  </div>
                </CardContent>
              </Card>

            </div>

            {/* Colonne Droite */}
            <div className="space-y-6">
              
              {/* Le coeur métier : Le Comité */}
              <Card className="shadow-sm border-orange-200">
                <CardHeader className="bg-orange-50/50 pb-4 border-b border-orange-100">
                  <CardTitle className="flex items-center gap-2 text-lg text-orange-900">
                    <CalendarIcon className="w-5 h-5 text-orange-600" />
                    Comité de Suivi
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-6 space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-red-50/30 p-4 rounded-lg border border-red-100">
                    <FormField control={form.control} name="prochaineEcheance" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="font-bold text-red-900">Date Prochaine Échéance</FormLabel>
                        <FormControl><Input type="date" {...field} value={echeanceCalculee?.date ?? field.value ?? ""} readOnly={!!echeanceCalculee} data-testid="input-prochaine-echeance" className="font-bold border-red-200 focus-visible:ring-red-500" /></FormControl>
                        <p data-testid="status-calcul-echeance" className="text-[11px] text-red-600/80">
                          {dateHistoriqueManuelle && calculTheorique
                            ? `Date enregistrée conservée. Calcul attendu : ${calculTheorique.date}.`
                            : echeanceCalculee
                            ? `Calcul automatique : ${echeanceCalculee.source === "visa" ? "date de visa" : "dernier comité tenu"} + ${echeanceCalculee.mois} mois. Cette date pilote l'alerte.`
                            : dernierComite
                              ? "Fréquence non chiffrée : saisissez l'échéance manuellement."
                              : "Saisie manuelle tant que la nature du projet ou la date de visa manque."}
                        </p>
                        {dateHistoriqueManuelle && calculTheorique && (
                          <Button
                            type="button"
                            variant="link"
                            data-testid="button-appliquer-calcul-echeance"
                            className="h-auto p-0 text-xs"
                            onClick={() => form.setValue("prochaineEcheance", calculTheorique.date, { shouldDirty: true })}
                          >
                            Appliquer le calcul
                          </Button>
                        )}
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="prochaineEcheanceNote" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Note sur l'échéance</FormLabel>
                        <FormControl><Input {...field} value={field.value || ""} dir="auto" placeholder="Ex: غير محدد" /></FormControl>
                      </FormItem>
                    )} />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <FormField control={form.control} name="dernierComite" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Date Dernier Comité</FormLabel>
                        <FormControl><Input type="date" {...field} value={field.value || ""} /></FormControl>
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="dernierComiteNote" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Note Dernier Comité</FormLabel>
                        <FormControl><Input {...field} value={field.value || ""} dir="auto" placeholder="Ex: لم يعقد اي اجتماع" /></FormControl>
                      </FormItem>
                    )} />
                  </div>

                  <FormField control={form.control} name="frequenceReunions" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Fréquence prévue des réunions (mois)</FormLabel>
                      <FormControl><Input {...field} value={field.value || ""} dir="auto" placeholder="Ex. : 3" /></FormControl>
                      <p className="text-xs text-muted-foreground">Indiquer un nombre de mois, ou la mention « كلما دعت الضرورة الى ذلك » si la fréquence est inconnue.</p>
                    </FormItem>
                  )} />

                  <FormField control={form.control} name="decision" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Décision</FormLabel>
                      <Select
                        value={field.value || "non-renseigne"}
                        onValueChange={(value) => field.onChange(value === "non-renseigne" ? null : value)}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Choisir une décision" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {field.value && !["A renouveler", "A reconduire tacitemment", "A maintenir", "A ne pas renouveler", "A résilier", "A clôturer"].includes(field.value) && (
                            <SelectItem value={field.value}>{field.value} (historique)</SelectItem>
                          )}
                          <SelectItem value="non-renseigne">Non renseignée</SelectItem>
                          <SelectItem value="A renouveler">A renouveler</SelectItem>
                          <SelectItem value="A reconduire tacitemment">A reconduire tacitemment</SelectItem>
                          <SelectItem value="A maintenir">A maintenir</SelectItem>
                          <SelectItem value="A ne pas renouveler">A ne pas renouveler</SelectItem>
                          <SelectItem value="A résilier">A résilier</SelectItem>
                          <SelectItem value="A clôturer">A clôturer</SelectItem>
                        </SelectContent>
                      </Select>
                    </FormItem>
                  )} />

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <FormField control={form.control} name="presidenceComite" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Présidence</FormLabel>
                        <FormControl><Input {...field} value={field.value || ""} dir="auto" /></FormControl>
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="membresComite" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Membres</FormLabel>
                        <FormControl><Textarea {...field} value={field.value || ""} dir="auto" className="min-h-[80px]" /></FormControl>
                      </FormItem>
                    )} />
                  </div>
                </CardContent>
              </Card>

              <Card className="shadow-sm">
                <CardHeader className="bg-muted/30 pb-4">
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <FileText className="w-5 h-5 text-secondary" />
                    Documents & commentaires
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-6 space-y-4">
                  <FormField control={form.control} name="documentsAjoutes" render={({ field }) => (
                    <FormItem className="space-y-6">
                      {(["convention", "pv"] as const).map(category => (
                        <DocumentHistoryField key={`${id}-${category}`} conventionId={id} category={category}
                          documents={convention.documents ?? []} pending={field.value ?? []} editable={canEdit}
                          removedPaths={form.watch("documentsRetires") ?? []}
                          onRemoveSaved={objectPath => {
                            const retires = form.getValues("documentsRetires") ?? [];
                            form.setValue("documentsRetires", retires.includes(objectPath)
                              ? retires.filter(path => path !== objectPath) : [...retires, objectPath], { shouldDirty: true });
                          }}
                          onAdd={document => form.setValue("documentsAjoutes", [...(form.getValues("documentsAjoutes") ?? []), document], { shouldDirty: true })}
                          onRemove={objectPath => form.setValue("documentsAjoutes", (form.getValues("documentsAjoutes") ?? []).filter(document => document.objectPath !== objectPath), { shouldDirty: true })}
                          onUploadingChange={active => setUploadsEnCours(count => count + (active ? 1 : -1))} />
                      ))}
                      <FormMessage />
                    </FormItem>
                  )} />
                  
                  <FormField control={form.control} name="commentaires" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Commentaires Libres</FormLabel>
                      <FormControl><Textarea {...field} value={field.value || ""} dir="auto" className="min-h-[100px]" /></FormControl>
                    </FormItem>
                  )} />
                  
                  <div className="pt-4 mt-4 border-t border-border flex justify-between text-xs text-muted-foreground">
                    <span>Créé le: {convention.creeLe ? format(new Date(convention.creeLe), "dd/MM/yyyy HH:mm") : "-"}</span>
                    <span>Modifié le: {convention.modifieLe ? format(new Date(convention.modifieLe), "dd/MM/yyyy HH:mm") : "-"}</span>
                  </div>
                </CardContent>
              </Card>

            </div>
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
                  readOnly={!canEdit}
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
              readOnly={!canEdit}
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
                  readOnly={!canEdit}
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
                disabled={isDeleting}
              >
                <Trash2 className="w-4 h-4 mr-2" />
                Supprimer
              </Button>
              <Button
                type="submit"
                disabled={saving || uploadsEnCours > 0 || isFetching || !reference.data}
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
          if (!isDeleting) setDeleteDialogOpen(open);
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
            <Button type="button" variant="destructive" onClick={handleDelete} disabled={isDeleting}>
              {isDeleting ? "Suppression..." : "Supprimer la convention"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
