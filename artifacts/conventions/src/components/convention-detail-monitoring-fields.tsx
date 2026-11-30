import { format } from "date-fns";
import type { UseFormReturn } from "react-hook-form";
import type { GetConventionQueryResult } from "@workspace/api-client-react";
import { DocumentHistoryField } from "@/components/document-history-field";
import type { EcheanceCalculee } from "@/lib/echeances";
import type { ConventionDetailInput, ConventionDetailValues } from "@/lib/convention-detail-schema";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { CalendarIcon, FileText } from "lucide-react";

type ConventionDetailForm = UseFormReturn<ConventionDetailInput, unknown, ConventionDetailValues>;

export function ConventionDetailMonitoringFields({
  form,
  convention,
  id,
  canEdit,
  echeanceCalculee,
  calculTheorique,
  dateHistoriqueManuelle,
  dernierComite,
  onUploadingChange,
}: {
  form: ConventionDetailForm;
  convention: GetConventionQueryResult;
  id: number;
  canEdit: boolean;
  echeanceCalculee: EcheanceCalculee | null;
  calculTheorique: EcheanceCalculee | null;
  dateHistoriqueManuelle: boolean;
  dernierComite?: string | null;
  onUploadingChange: (active: boolean) => void;
}) {
  return (
    <div className="space-y-6">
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
                  <Button type="button" variant="link" data-testid="button-appliquer-calcul-echeance" className="h-auto p-0 text-xs"
                    onClick={() => form.setValue("prochaineEcheance", calculTheorique.date, { shouldDirty: true })}>
                    Appliquer le calcul
                  </Button>
                )}
              </FormItem>
            )} />
            <FormField control={form.control} name="prochaineEcheanceNote" render={({ field }) => (
              <FormItem><FormLabel>Note sur l'échéance</FormLabel><FormControl><Input {...field} value={field.value || ""} dir="auto" placeholder="Ex: غير محدد" /></FormControl></FormItem>
            )} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField control={form.control} name="dernierComite" render={({ field }) => (
              <FormItem><FormLabel>Date Dernier Comité</FormLabel><FormControl><Input type="date" {...field} value={field.value || ""} /></FormControl></FormItem>
            )} />
            <FormField control={form.control} name="dernierComiteNote" render={({ field }) => (
              <FormItem><FormLabel>Note Dernier Comité</FormLabel><FormControl><Input {...field} value={field.value || ""} dir="auto" placeholder="Ex: لم يعقد اي اجتماع" /></FormControl></FormItem>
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
              <Select value={field.value || "non-renseigne"} onValueChange={(value) => field.onChange(value === "non-renseigne" ? null : value)}>
                <FormControl><SelectTrigger><SelectValue placeholder="Choisir une décision" /></SelectTrigger></FormControl>
                <SelectContent>
                  {field.value && !["A renouveler", "A reconduire tacitemment", "A maintenir", "A ne pas renouveler", "A résilier", "A clôturer"].includes(field.value) && <SelectItem value={field.value}>{field.value} (historique)</SelectItem>}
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
              <FormItem><FormLabel>Présidence</FormLabel><FormControl><Input {...field} value={field.value || ""} dir="auto" /></FormControl></FormItem>
            )} />
            <FormField control={form.control} name="membresComite" render={({ field }) => (
              <FormItem><FormLabel>Membres</FormLabel><FormControl><Textarea {...field} value={field.value || ""} dir="auto" className="min-h-[80px]" /></FormControl></FormItem>
            )} />
          </div>
        </CardContent>
      </Card>

      <Card className="shadow-sm">
        <CardHeader className="bg-muted/30 pb-4">
          <CardTitle className="flex items-center gap-2 text-lg"><FileText className="w-5 h-5 text-secondary" />Documents & commentaires</CardTitle>
        </CardHeader>
        <CardContent className="pt-6 space-y-4">
          <FormField control={form.control} name="documentsAjoutes" render={({ field }) => (
            <FormItem className="space-y-6">
              {(["convention", "pv"] as const).map(category => (
                <DocumentHistoryField key={`${id}-${category}`} conventionId={id} category={category}
                  documents={convention.documents ?? []} pending={field.value ?? []} editable={canEdit}
                  removedPaths={form.watch("documentsRetires") ?? []}
                  onRemoveSaved={objectPath => {
                    const removed = form.getValues("documentsRetires") ?? [];
                    form.setValue("documentsRetires", removed.includes(objectPath)
                      ? removed.filter(path => path !== objectPath) : [...removed, objectPath], { shouldDirty: true });
                  }}
                  onAdd={document => form.setValue("documentsAjoutes", [...(form.getValues("documentsAjoutes") ?? []), document], { shouldDirty: true })}
                  onRemove={objectPath => form.setValue("documentsAjoutes", (form.getValues("documentsAjoutes") ?? []).filter(document => document.objectPath !== objectPath), { shouldDirty: true })}
                  onUploadingChange={onUploadingChange} />
              ))}
              <FormMessage />
            </FormItem>
          )} />
          <FormField control={form.control} name="commentaires" render={({ field }) => (
            <FormItem><FormLabel>Commentaires Libres</FormLabel><FormControl><Textarea {...field} value={field.value || ""} dir="auto" className="min-h-[100px]" /></FormControl></FormItem>
          )} />
          <div className="pt-4 mt-4 border-t border-border flex justify-between text-xs text-muted-foreground">
            <span>Créé le: {convention.creeLe ? format(new Date(convention.creeLe), "dd/MM/yyyy HH:mm") : "-"}</span>
            <span>Modifié le: {convention.modifieLe ? format(new Date(convention.modifieLe), "dd/MM/yyyy HH:mm") : "-"}</span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
