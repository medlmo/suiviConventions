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
import { useToast } from "@/hooks/use-toast";
import { useAuth, errorMessage, rattachementUtilisateur } from "@/hooks/use-auth";

import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { useReferenceData } from "@/hooks/use-reference-data";
import { calculerEcheance } from "@/lib/echeances";
import { ArrowLeft, Save } from "lucide-react";
import { conventionCreateSchema, type ConventionCreateInput, type ConventionCreateValues } from "@/lib/convention-create-schema";
import {
  ConventionCreateCommitteeFields,
  ConventionCreateDocumentFields,
  ConventionCreateFinancialFields,
  ConventionCreateIdentityFields,
  ConventionCreateTitleFields,
} from "@/components/convention-create-sections";

export default function ConventionCreate() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const reference = useReferenceData();

  const createMutation = useCreateConvention();
  const [uploadsEnCours, setUploadsEnCours] = useState(0);

  const form = useForm<ConventionCreateInput, unknown, ConventionCreateValues>({
    resolver: zodResolver(conventionCreateSchema),
    defaultValues: {
      nomConvention: "",
      objetConventionFr: "",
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

  const onSubmit = (data: ConventionCreateValues) => {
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
          
          <ConventionCreateTitleFields form={form} />
          <ConventionCreateIdentityFields
            form={form}
            rattachementChoisi={rattachementChoisi}
            reference={reference.data}
          />

          <ConventionCreateFinancialFields form={form} />
          
          <ConventionCreateCommitteeFields
            form={form}
            echeanceCalculee={echeanceCalculee}
            dernierComite={dernierComite}
          />
          <ConventionCreateDocumentFields
            form={form}
            onUploadingChange={active => setUploadsEnCours(count => count + (active ? 1 : -1))}
          />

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
