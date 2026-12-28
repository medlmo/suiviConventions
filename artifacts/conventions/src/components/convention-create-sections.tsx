import type { UseFormReturn } from "react-hook-form";
import { DocumentHistoryField } from "@/components/document-history-field";
import { SearchableOptionSelect } from "@/components/searchable-option-select";
import { MontantInput } from "@/components/montant-input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RattachementSelect, ServiceSelect } from "@/components/organisation-selects";
import {
  estCommune,
  estProvincePrefecture,
  MaitriseOuvrageSelect,
} from "@/components/maitrise-ouvrage-select";
import { STATUT_CONVENTION_INITIAL_OPTIONS } from "@/lib/convention-options";
import { changeProvinceSelection } from "@/lib/localisation";
import type { EcheanceCalculee } from "@/lib/echeances";
import type { ConventionCreateInput, ConventionCreateValues } from "@/lib/convention-create-schema";
import type { ReferenceData } from "@/hooks/use-reference-data";
import { CalendarIcon, FileText, Info, Wallet } from "lucide-react";

type ConventionCreateForm = UseFormReturn<ConventionCreateInput, unknown, ConventionCreateValues>;

export function ConventionCreateTitleFields({ form }: { form: ConventionCreateForm }) {
  return (
    <Card className="border-t-4 border-t-primary shadow-sm bg-card">
      <CardContent className="pt-6">
        <FormField control={form.control} name="nomConvention" render={({ field }) => (
          <FormItem>
            <FormLabel className="text-base font-bold uppercase tracking-wider text-primary">Intitulé de la convention (arabe) *</FormLabel>
            <FormControl>
              <Textarea {...field} dir="auto" placeholder="Ex: اتفاقية شراكة مع العصبة المغربية..." className="text-base font-normal min-h-[100px] leading-normal bg-accent/10 border-accent resize-y" />
            </FormControl>
            <FormMessage />
          </FormItem>
        )} />
        <FormField control={form.control} name="objetConventionFr" render={({ field }) => (
          <FormItem className="mt-5">
            <FormLabel className="text-base font-bold uppercase tracking-wider text-primary">Intitulé de la convention (français) *</FormLabel>
            <FormControl>
              <Textarea {...field} required value={field.value || ""} dir="auto" placeholder="Saisir l'objet de la convention en français" className="text-base font-normal min-h-[80px] leading-normal resize-y" />
            </FormControl>
            <FormMessage />
          </FormItem>
        )} />
      </CardContent>
    </Card>
  );
}

export function ConventionCreateIdentityFields({
  form, rattachementChoisi, reference,
}: {
  form: ConventionCreateForm;
  rattachementChoisi?: string | null;
  reference: ReferenceData | undefined;
}) {
  const provincesPrefectures = form.watch("provincesPrefectures") ?? [];
  return (
    <Card className="shadow-sm">
      <CardHeader className="bg-muted/30 pb-4">
        <CardTitle className="flex items-center gap-2 text-lg"><Info className="w-5 h-5 text-secondary" />Informations Clés</CardTitle>
      </CardHeader>
      <CardContent className="pt-6 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField control={form.control} name="rattachement" render={({ field }) => (
            <FormItem>
              <FormLabel>Rattachement (Direction/Division) *</FormLabel>
              <RattachementSelect value={field.value} onValueChange={(value) => {
                field.onChange(value);
                form.setValue("responsableProjet", null, { shouldDirty: true });
              }} />
              <FormMessage />
            </FormItem>
          )} />
          <FormField control={form.control} name="responsableProjet" render={({ field }) => (
            <FormItem>
              <FormLabel>Responsable du projet *</FormLabel>
              <ServiceSelect rattachement={rattachementChoisi} value={field.value} onValueChange={field.onChange} />
              <FormMessage />
            </FormItem>
          )} />
          <FormField control={form.control} name="statutConvention" render={({ field }) => (
            <FormItem>
              <FormLabel>Statut</FormLabel>
              <Select value={field.value || "non-renseigne"} onValueChange={(value) => field.onChange(value === "non-renseigne" ? null : value)}>
                <FormControl><SelectTrigger><SelectValue placeholder="Choisir un statut" /></SelectTrigger></FormControl>
                <SelectContent>
                  <SelectItem value="non-renseigne">Non renseigné</SelectItem>
                  {STATUT_CONVENTION_INITIAL_OPTIONS.map((status) => <SelectItem key={status} value={status}>{status}</SelectItem>)}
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
              <Select value={field.value || ""} onValueChange={field.onChange}>
                <FormControl><SelectTrigger><SelectValue placeholder="Choisir une compétence" /></SelectTrigger></FormControl>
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
                <FormControl><SelectTrigger><SelectValue placeholder="Choisir un type de session" /></SelectTrigger></FormControl>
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
            <FormItem><FormLabel>Date de visa</FormLabel><FormControl><Input type="date" {...field} value={field.value || ""} /></FormControl></FormItem>
          )} />
          <FormField control={form.control} name="nature" render={({ field }) => (
            <FormItem>
              <FormLabel>Objet</FormLabel>
              <Select value={field.value || ""} onValueChange={field.onChange}>
                <FormControl><SelectTrigger><SelectValue placeholder="Choisir un objet" /></SelectTrigger></FormControl>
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
              <MaitriseOuvrageSelect
                label="initiateur"
                intitule="un initiateur"
                multiple={false}
                value={field.value}
                onChange={field.onChange}
              />
            </FormItem>
          )} />
          <FormField control={form.control} name="secteur" render={({ field }) => (
            <FormItem>
              <FormLabel>Secteur</FormLabel>
              <SearchableOptionSelect value={field.value} onChange={field.onChange} options={(reference?.secteurs ?? []).map(({ nom }) => nom)} label="Secteur" placeholder="Choisir un secteur" />
            </FormItem>
          )} />
          <FormField control={form.control} name="provincesPrefectures" render={({ field }) => (
            <FormItem>
              <FormLabel>Préfecture(s) / Province(s)</FormLabel>
              <MaitriseOuvrageSelect label="localisation-provinces-prefectures" intitule="préfectures et provinces" filtrerOptions={estProvincePrefecture} permettreToutSelectionner value={field.value} onChange={selection => changeProvinceSelection(
                reference,
                selection,
                form.getValues("communes") ?? [],
                field.onChange,
                communes => form.setValue("communes", communes, { shouldDirty: true, shouldValidate: true }),
              )} />
            </FormItem>
          )} />
          <FormField control={form.control} name="communes" render={({ field }) => (
            <FormItem>
              <FormLabel>Commune(s)</FormLabel>
              <MaitriseOuvrageSelect label="localisation-communes" intitule="communes" filtrerOptions={estCommune} permettreToutSelectionner territoiresParents={provincesPrefectures} value={field.value} onChange={field.onChange} />
            </FormItem>
          )} />
        </div>
      </CardContent>
    </Card>
  );
}

export function ConventionCreateFinancialFields({ form }: { form: ConventionCreateForm }) {
  return (
    <Card className="shadow-sm">
      <CardHeader className="bg-muted/30 pb-4">
        <CardTitle className="flex items-center gap-2 text-lg"><Wallet className="w-5 h-5 text-secondary" />Budget & Maîtrise d'ouvrage</CardTitle>
      </CardHeader>
      <CardContent className="pt-6 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField control={form.control} name="enveloppeBudgetaire" render={({ field }) => (
            <FormItem><FormLabel>Enveloppe budgétaire (MAD)</FormLabel><FormControl><MontantInput {...field} value={field.value ?? ""} placeholder="0,00" /></FormControl><FormMessage /></FormItem>
          )} />
          <FormField control={form.control} name="contributionRegion" render={({ field }) => (
            <FormItem><FormLabel>Contribution de la Région (MAD)</FormLabel><FormControl><MontantInput {...field} value={field.value ?? ""} placeholder="0,00" /></FormControl><FormMessage /></FormItem>
          )} />
        </div>
        <FormField control={form.control} name="natureFonds" render={({ field }) => (
          <FormItem>
            <FormLabel>Nature des fonds</FormLabel>
            <Select value={field.value || "Propres"} onValueChange={field.onChange}>
              <FormControl><SelectTrigger><SelectValue placeholder="Choisir une nature de fonds" /></SelectTrigger></FormControl>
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
            <FormItem><FormLabel>Partenaires</FormLabel><MaitriseOuvrageSelect label="partenaires" intitule="partenaires signataires" value={field.value} onChange={field.onChange} /></FormItem>
          )} />
          <FormField control={form.control} name="porteurProjet" render={({ field }) => (
            <FormItem><FormLabel>Porteur du projet</FormLabel><MaitriseOuvrageSelect label="porteur-de-projet" intitule="porteur de projet" multiple={false} value={field.value} onChange={field.onChange} /><FormMessage /></FormItem>
          )} />
          <FormField control={form.control} name="maitriseOuvrage" render={({ field }) => (
            <FormItem><FormLabel>Maîtrise d'ouvrage</FormLabel><MaitriseOuvrageSelect label="maitrise-ouvrage" value={field.value} onChange={field.onChange} /></FormItem>
          )} />
          <FormField control={form.control} name="maitriseOuvrageDeleguee" render={({ field }) => (
            <FormItem><FormLabel>Maîtrise d'ouvrage déléguée</FormLabel><MaitriseOuvrageSelect label="maitrise-ouvrage-deleguee" value={field.value} onChange={field.onChange} /></FormItem>
          )} />
        </div>
      </CardContent>
    </Card>
  );
}

export function ConventionCreateCommitteeFields({
  form, echeanceCalculee, dernierComite,
}: {
  form: ConventionCreateForm;
  echeanceCalculee: EcheanceCalculee | null;
  dernierComite?: string | null;
}) {
  return (
    <Card className="shadow-sm border-orange-200">
      <CardHeader className="bg-orange-50/50 pb-4 border-b border-orange-100">
        <CardTitle className="flex items-center gap-2 text-lg text-orange-900"><CalendarIcon className="w-5 h-5 text-orange-600" />Comité & Échéances (Initialisation)</CardTitle>
        <CardDescription>Ces dates déclencheront les alertes du tableau de bord.</CardDescription>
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
            <FormItem><FormLabel>Note sur l'échéance</FormLabel><FormControl><Input {...field} value={field.value || ""} dir="auto" placeholder="Si la date n'est pas connue..." /></FormControl></FormItem>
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
            <FormItem><FormLabel>Dernier comité tenu</FormLabel><FormControl><Input type="date" {...field} value={field.value || ""} /></FormControl></FormItem>
          )} />
          <FormField control={form.control} name="dernierComiteNote" render={({ field }) => (
            <FormItem><FormLabel>Mention (si aucune date)</FormLabel><FormControl><Input {...field} value={field.value || ""} dir="auto" placeholder="Ex : لم يعقد اي اجتماع" /></FormControl></FormItem>
          )} />
          <FormField control={form.control} name="presidenceComite" render={({ field }) => (
            <FormItem><FormLabel>Présidence du comité</FormLabel><FormControl><Input {...field} value={field.value || ""} dir="auto" /></FormControl></FormItem>
          )} />
        </div>
        <FormField control={form.control} name="membresComite" render={({ field }) => (
          <FormItem><FormLabel>Membres du comité</FormLabel><FormControl><Textarea {...field} value={field.value || ""} dir="auto" className="min-h-[80px]" /></FormControl></FormItem>
        )} />
      </CardContent>
    </Card>
  );
}

export function ConventionCreateDocumentFields({
  form, onUploadingChange,
}: {
  form: ConventionCreateForm;
  onUploadingChange: (active: boolean) => void;
}) {
  return (
    <Card className="shadow-sm">
      <CardHeader className="bg-muted/30 pb-4">
        <CardTitle className="flex items-center gap-2 text-lg"><FileText className="w-5 h-5 text-secondary" />Documents & commentaires</CardTitle>
      </CardHeader>
      <CardContent className="pt-6 space-y-4">
        <FormField control={form.control} name="documentsAjoutes" render={({ field }) => (
          <FormItem>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(["convention", "pv"] as const).map(category => (
                <DocumentHistoryField key={category} category={category} documents={[]} pending={field.value ?? []} editable
                  onAdd={document => form.setValue("documentsAjoutes", [...(form.getValues("documentsAjoutes") ?? []), document], { shouldDirty: true })}
                  onRemove={objectPath => form.setValue("documentsAjoutes", (form.getValues("documentsAjoutes") ?? []).filter(document => document.objectPath !== objectPath), { shouldDirty: true })}
                  onUploadingChange={onUploadingChange} />
              ))}
            </div>
            <FormMessage />
          </FormItem>
        )} />
        <FormField control={form.control} name="commentaires" render={({ field }) => (
          <FormItem><FormLabel>Commentaires</FormLabel><FormControl><Textarea {...field} value={field.value || ""} dir="auto" className="min-h-[100px]" /></FormControl></FormItem>
        )} />
      </CardContent>
    </Card>
  );
}
