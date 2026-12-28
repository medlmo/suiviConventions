import type { UseFormReturn } from "react-hook-form";
import { SearchableOptionSelect } from "@/components/searchable-option-select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RattachementSelect, ServiceSelect } from "@/components/organisation-selects";
import { estCommune, estProvincePrefecture, MaitriseOuvrageSelect } from "@/components/maitrise-ouvrage-select";
import { STATUT_CONVENTION_INITIAL_OPTIONS, STATUT_CONVENTION_RETIREE } from "@/lib/convention-options";
import type { ReferenceData } from "@/hooks/use-reference-data";
import type { ConventionDetailInput, ConventionDetailValues } from "@/lib/convention-detail-schema";
import { Info } from "lucide-react";
import { changeProvinceSelection } from "@/lib/localisation";

type ConventionDetailForm = UseFormReturn<ConventionDetailInput, unknown, ConventionDetailValues>;

export function ConventionDetailIdentification({
  form, rattachementChoisi, reference,
}: {
  form: ConventionDetailForm;
  rattachementChoisi?: string | null;
  reference: ReferenceData | undefined;
}) {
  const provincesPrefectures = form.watch("provincesPrefectures") ?? [];
  return (
    <Card className="shadow-sm">
      <CardHeader className="bg-muted/30 pb-4">
        <CardTitle className="flex items-center gap-2 text-lg"><Info className="w-5 h-5 text-secondary" />Identification</CardTitle>
      </CardHeader>
      <CardContent className="pt-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                  {field.value && ![
                    ...STATUT_CONVENTION_INITIAL_OPTIONS,
                    "non-renseigne",
                    "En cours",
                    "Arrivée à terme",
                    "Résiliée",
                  ].includes(field.value) && (
                    <SelectItem value={field.value} disabled={field.value === STATUT_CONVENTION_RETIREE}>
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
              <RattachementSelect value={field.value} onValueChange={(value) => {
                field.onChange(value);
                form.setValue("responsableProjet", null, { shouldDirty: true });
              }} />
            </FormItem>
          )} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField control={form.control} name="responsableProjet" render={({ field }) => (
            <FormItem><FormLabel>Responsable Projet</FormLabel><ServiceSelect rattachement={rattachementChoisi} value={field.value} onValueChange={field.onChange} /></FormItem>
          )} />
          <FormField control={form.control} name="typeSession" render={({ field }) => (
            <FormItem>
              <FormLabel>Type de la session</FormLabel>
              <Select value={field.value || ""} onValueChange={field.onChange}>
                <FormControl><SelectTrigger><SelectValue placeholder="Choisir un type de session" /></SelectTrigger></FormControl>
                <SelectContent>
                  {field.value && !["Ordinaire", "Extraordinaire"].includes(field.value) && <SelectItem value={field.value}>{field.value} (historique)</SelectItem>}
                  <SelectItem value="Ordinaire">Ordinaire</SelectItem>
                  <SelectItem value="Extraordinaire">Extraordinaire</SelectItem>
                </SelectContent>
              </Select>
            </FormItem>
          )} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField control={form.control} name="session" render={({ field }) => (
            <FormItem><FormLabel>Session *</FormLabel><FormControl><Input type="date" {...field} value={field.value || ""} /></FormControl><FormMessage /></FormItem>
          )} />
          <FormField control={form.control} name="dateVisa" render={({ field }) => (
            <FormItem><FormLabel>Date de Visa</FormLabel><FormControl><Input type="date" {...field} value={field.value || ""} /></FormControl></FormItem>
          )} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField control={form.control} name="competence" render={({ field }) => (
            <FormItem>
              <FormLabel>Compétence</FormLabel>
              <Select value={field.value || ""} onValueChange={field.onChange}>
                <FormControl><SelectTrigger><SelectValue placeholder="Choisir une compétence" /></SelectTrigger></FormControl>
                <SelectContent>
                  {field.value && !["Propre", "Partagée", "Transférée"].includes(field.value) && <SelectItem value={field.value}>{field.value} (historique)</SelectItem>}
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
                <FormControl><SelectTrigger><SelectValue placeholder="Choisir un objet" /></SelectTrigger></FormControl>
                <SelectContent>
                  {field.value && !["Infrastructure", "Coopération décentralisée", "Subventions", "Prestations"].includes(field.value) && <SelectItem value={field.value}>{field.value} (historique)</SelectItem>}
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
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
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
