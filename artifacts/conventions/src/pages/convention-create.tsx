import { useLocation } from "wouter";
import { 
  useCreateConvention,
  getGetResumeAlertesQueryKey,
  getListAlertesQueryKey,
  getListConventionsQueryKey,
  getGetAgendaQueryKey,
  getGetOptionsFiltresQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { useEffect, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useToast } from "@/hooks/use-toast";
import { DocumentHistoryField } from "@/components/document-history-field";
import { SearchableOptionSelect } from "@/components/searchable-option-select";
import { useAuth, errorMessage, rattachementUtilisateur } from "@/hooks/use-auth";
import { MontantInput } from "@/components/montant-input";

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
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
import { INITIATEUR_OPTIONS, STATUT_CONVENTION_INITIAL_OPTIONS } from "@/lib/convention-options";
import { ArrowLeft, Save, CalendarIcon, FileText, Info, Wallet } from "lucide-react";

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
  rattachement: z.string().nullable().optional()
    .refine(value => typeof value === "string" && value.trim().length > 0, "Le rattachement est obligatoire"),
  responsableProjet: z.string().nullable().optional()
    .refine(value => typeof value === "string" && value.trim().length > 0, "Le responsable du projet est obligatoire"),
  typeSession: z.enum(["Ordinaire", "Extraordinaire"]).nullable().optional(),
  session: z.string().min(1, "La date de session est obligatoire"),
  dateVisa: z.string().nullable().optional(),
  statutConvention: z.string().nullable().optional(),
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
  commentaires: z.string().nullable().optional(),
}).superRefine((valeurs, contexte) => {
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

export default function ConventionCreate() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const reference = useReferenceData();

  const createMutation = useCreateConvention();
  const [uploadsEnCours, setUploadsEnCours] = useState(0);

  const form = useForm<FormInput, unknown, FormValues>({
    resolver: zodResolver(conventionSchema),
    defaultValues: {
      nomConvention: "",
      session: "",
      documentsAjoutes: [],
      statutConvention: "En cours",
      natureFonds: "Propres",
      porteurProjet: null,
      maitriseOuvrage: [],
      maitriseOuvrageDeleguee: [],
      partenaires: [],
      provincesPrefectures: [],
      communes: [],
      rattachement: user && (user.role === "chef_division" || user.role === "chef_service") ? rattachementUtilisateur(user) : null,
      responsableProjet: user?.role === "chef_service" ? user.service : null,
    }
  });
  const rattachementChoisi = form.watch("rattachement");
  const [nature, dateVisa, dernierComite, frequenceReunions] =
    form.watch(["nature", "dateVisa", "dernierComite", "frequenceReunions"]);
  const echeanceCalculee = calculerEcheance({ nature, dateVisa, dernierComite, frequenceReunions });
  const derniereEcheanceAutomatique = useRef<string | null>(null);

  useEffect(() => {
    const ancienneDateAutomatique = derniereEcheanceAutomatique.current;
    if (echeanceCalculee) {
      if (form.getValues("prochaineEcheance") !== echeanceCalculee.date) {
        form.setValue("prochaineEcheance", echeanceCalculee.date, { shouldDirty: true });
      }
      derniereEcheanceAutomatique.current = echeanceCalculee.date;
    } else if (ancienneDateAutomatique && form.getValues("prochaineEcheance") === ancienneDateAutomatique) {
      form.setValue("prochaineEcheance", null, { shouldDirty: true });
      derniereEcheanceAutomatique.current = null;
    }
  }, [echeanceCalculee?.date, form]);

  const onSubmit = (data: FormValues) => {
    if (uploadsEnCours > 0 || createMutation.isPending) return;
    if (!user || user.role === "directeur" || user.role === "directeur_general_services") return;
    if (!reference.data) {
      toast({ variant: "destructive", title: "Référentiel indisponible", description: "Réessayez avant d’enregistrer la convention." }); return;
    }
    if ((user.role === "chef_division" || user.role === "chef_service") && data.rattachement !== rattachementUtilisateur(user)) {
      toast({ variant: "destructive", title: "Rattachement non autorisé", description: "Choisissez le rattachement de votre compte." }); return;
    }
    if (user.role === "chef_service" && data.responsableProjet !== user.service) {
      toast({ variant: "destructive", title: "Service non autorisé", description: "Choisissez votre service." }); return;
    }
    const cleanData = Object.fromEntries(
      Object.entries(data).map(([k, v]) => [k, v === "" ? null : v])
    );
    const calcul = calculerEcheance(data);
    if (calcul) cleanData.prochaineEcheance = calcul.date;
    
    // Type casting pour l'input
    createMutation.mutate({ data: cleanData as any }, {
      onSuccess: (newConvention) => {
        toast({
          title: "Convention créée",
          description: "La convention a été enregistrée avec succès.",
        });
        queryClient.invalidateQueries({ queryKey: getGetResumeAlertesQueryKey() });
        queryClient.invalidateQueries({ queryKey: getListAlertesQueryKey() });
        queryClient.invalidateQueries({ queryKey: getListConventionsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetAgendaQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetOptionsFiltresQueryKey() });
        setLocation(`/conventions/${newConvention.id}`);
      },
      onError: (error) => {
        if ((error as { status?: number }).status === 401) window.dispatchEvent(new Event("conventions-session-expired"));
        toast({
          variant: "destructive",
          title: "Erreur",
          description: errorMessage(error),
        });
      }
    });
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-20 animate-in fade-in duration-300">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" onClick={() => setLocation("/conventions")} className="rounded-full">
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <div>
          <h1 className="text-2xl font-bold">Nouvelle Convention</h1>
          <p className="text-muted-foreground text-sm">Ajoutez une nouvelle convention au suivi.</p>
        </div>
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
          <fieldset disabled={createMutation.isPending} className="space-y-8 min-w-0">
          
          <Card className="border-t-4 border-t-primary shadow-sm bg-card">
            <CardContent className="pt-6">
              <FormField
                control={form.control}
                name="nomConvention"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-base font-bold uppercase tracking-wider text-primary">Intitulé de la convention (arabe) *</FormLabel>
                    <FormControl>
                      <Textarea 
                        {...field} 
                        dir="auto"
                        placeholder="Ex: اتفاقية شراكة مع العصبة المغربية..."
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
                    <FormLabel className="text-base font-bold uppercase tracking-wider text-primary">Intitulé de la convention (français)</FormLabel>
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

          <Card className="shadow-sm">
            <CardHeader className="bg-muted/30 pb-4">
              <CardTitle className="flex items-center gap-2 text-lg">
                <Info className="w-5 h-5 text-secondary" />
                Informations Clés
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-6 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField control={form.control} name="rattachement" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Rattachement (Direction/Division) *</FormLabel>
                    <RattachementSelect
                      value={field.value}
                      onValueChange={(valeur) => {
                        field.onChange(valeur);
                        form.setValue("responsableProjet", null, { shouldDirty: true });
                      }}
                    />
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="responsableProjet" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Responsable du projet *</FormLabel>
                    <ServiceSelect
                      rattachement={rattachementChoisi}
                      value={field.value}
                      onValueChange={field.onChange}
                    />
                    <FormMessage />
                  </FormItem>
                )} />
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
                      </SelectContent>
                    </Select>
                  </FormItem>
                )} />
                <FormField control={form.control} name="competence" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Compétence</FormLabel>
                    <Select
                      value={field.value || ""}
                      onValueChange={field.onChange}
                    >
                      <FormControl>
                        <SelectTrigger>
                        <SelectValue placeholder="Choisir une compétence" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="Propre">Propre</SelectItem>
                        <SelectItem value="Partagée">Partagée</SelectItem>
                        <SelectItem value="Transférée">Transférée</SelectItem>
                      </SelectContent>
                    </Select>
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
                        <SelectItem value="Ordinaire">Ordinaire</SelectItem>
                        <SelectItem value="Extraordinaire">Extraordinaire</SelectItem>
                      </SelectContent>
                    </Select>
                  </FormItem>
                )} />
                <FormField control={form.control} name="session" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Session *</FormLabel>
                    <FormControl><Input type="date" {...field} value={field.value || ""} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="dateVisa" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Date de visa</FormLabel>
                    <FormControl><Input type="date" {...field} value={field.value || ""} /></FormControl>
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
                        <SelectItem value="Infrastructure">Infrastructure</SelectItem>
                        <SelectItem value="Coopération décentralisée">Coopération décentralisée</SelectItem>
                        <SelectItem value="Subventions">Subventions</SelectItem>
                        <SelectItem value="Prestations">Prestations</SelectItem>
                      </SelectContent>
                    </Select>
                  </FormItem>
                )} />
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
                Budget & Maîtrise d'ouvrage
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-6 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField control={form.control} name="enveloppeBudgetaire" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Enveloppe budgétaire (MAD)</FormLabel>
                    <FormControl><MontantInput {...field} value={field.value ?? ""} placeholder="0,00" /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="contributionRegion" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Contribution de la Région (MAD)</FormLabel>
                    <FormControl><MontantInput {...field} value={field.value ?? ""} placeholder="0,00" /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
              <FormField control={form.control} name="natureFonds" render={({ field }) => (
                <FormItem>
                  <FormLabel>Nature des fonds</FormLabel>
                  <Select
                    value={field.value || "Propres"}
                    onValueChange={field.onChange}
                  >
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Choisir une nature de fonds" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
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
          
          <Card className="shadow-sm border-orange-200">
            <CardHeader className="bg-orange-50/50 pb-4 border-b border-orange-100">
              <CardTitle className="flex items-center gap-2 text-lg text-orange-900">
                <CalendarIcon className="w-5 h-5 text-orange-600" />
                Comité & Échéances (Initialisation)
              </CardTitle>
              <CardDescription>
                Ces dates déclencheront les alertes du tableau de bord.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-6 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 bg-red-50/30 p-5 rounded-lg border border-red-100">
                <FormField control={form.control} name="prochaineEcheance" render={({ field }) => (
                  <FormItem>
                    <FormLabel className="font-bold text-red-900">Date Prochaine Échéance</FormLabel>
                    <FormControl><Input type="date" {...field} value={echeanceCalculee?.date ?? field.value ?? ""} readOnly={!!echeanceCalculee} data-testid="input-prochaine-echeance" className="border-red-200 focus-visible:ring-red-500" /></FormControl>
                    <p data-testid="status-calcul-echeance" className="text-xs text-muted-foreground">
                      {echeanceCalculee
                        ? `Calcul automatique : ${echeanceCalculee.source === "visa" ? "date de visa" : "dernier comité tenu"} + ${echeanceCalculee.mois} mois.`
                        : dernierComite
                          ? "Fréquence non chiffrée : saisissez l'échéance manuellement."
                          : "Saisie manuelle tant que la nature du projet ou la date de visa manque."}
                    </p>
                  </FormItem>
                )} />
                <FormField control={form.control} name="prochaineEcheanceNote" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Note sur l'échéance</FormLabel>
                    <FormControl><Input {...field} value={field.value || ""} dir="auto" placeholder="Si la date n'est pas connue..." /></FormControl>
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

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField control={form.control} name="dernierComite" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Dernier comité tenu</FormLabel>
                    <FormControl><Input type="date" {...field} value={field.value || ""} /></FormControl>
                  </FormItem>
                )} />
                <FormField control={form.control} name="dernierComiteNote" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Mention (si aucune date)</FormLabel>
                    <FormControl><Input {...field} value={field.value || ""} dir="auto" placeholder="Ex : لم يعقد اي اجتماع" /></FormControl>
                  </FormItem>
                )} />
                <FormField control={form.control} name="presidenceComite" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Présidence du comité</FormLabel>
                    <FormControl><Input {...field} value={field.value || ""} dir="auto" /></FormControl>
                  </FormItem>
                )} />
              </div>

              <FormField control={form.control} name="membresComite" render={({ field }) => (
                <FormItem>
                  <FormLabel>Membres du comité</FormLabel>
                  <FormControl><Textarea {...field} value={field.value || ""} dir="auto" className="min-h-[80px]" /></FormControl>
                </FormItem>
              )} />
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
                <FormItem>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {(["convention", "pv"] as const).map(category => (
                      <DocumentHistoryField key={category} category={category} documents={[]} pending={field.value ?? []} editable
                        onAdd={document => form.setValue("documentsAjoutes", [...(form.getValues("documentsAjoutes") ?? []), document], { shouldDirty: true })}
                        onRemove={objectPath => form.setValue("documentsAjoutes", (form.getValues("documentsAjoutes") ?? []).filter(document => document.objectPath !== objectPath), { shouldDirty: true })}
                        onUploadingChange={active => setUploadsEnCours(count => count + (active ? 1 : -1))} />
                    ))}
                  </div>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="commentaires" render={({ field }) => (
                <FormItem>
                  <FormLabel>Commentaires</FormLabel>
                  <FormControl><Textarea {...field} value={field.value || ""} dir="auto" className="min-h-[100px]" /></FormControl>
                </FormItem>
              )} />
            </CardContent>
          </Card>

          <div className="flex justify-end gap-4">
            <Button type="button" variant="outline" onClick={() => setLocation("/conventions")}>
              Annuler
            </Button>
             <Button type="submit" size="lg" disabled={createMutation.isPending || uploadsEnCours > 0 || !reference.data} className="bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm">
              <Save className="w-5 h-5 mr-2" />
              {createMutation.isPending ? "Création..." : "Créer la convention"}
            </Button>
          </div>
          </fieldset>
        </form>
      </Form>
    </div>
  );
}
