import type { UseFormReturn } from "react-hook-form";
import { MontantInput } from "@/components/montant-input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MaitriseOuvrageSelect } from "@/components/maitrise-ouvrage-select";
import type { ConventionDetailInput, ConventionDetailValues } from "@/lib/convention-detail-schema";
import { Wallet } from "lucide-react";

type ConventionDetailForm = UseFormReturn<ConventionDetailInput, unknown, ConventionDetailValues>;

export function ConventionDetailFinancialFields({ form }: { form: ConventionDetailForm }) {
  return (
    <Card className="shadow-sm">
      <CardHeader className="bg-muted/30 pb-4">
        <CardTitle className="flex items-center gap-2 text-lg"><Wallet className="w-5 h-5 text-secondary" />Budget & Maîtrise d'Ouvrage</CardTitle>
      </CardHeader>
      <CardContent className="pt-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
            <Select value={field.value || "non-renseigne"} onValueChange={(value) => field.onChange(value === "non-renseigne" ? null : value)}>
              <FormControl><SelectTrigger><SelectValue placeholder="Choisir une nature de fonds" /></SelectTrigger></FormControl>
              <SelectContent>
                {field.value && !["Propres", "FEC", "Banque commerciale", "Contribution des partenaires", "Fonds internationaux"].includes(field.value) && <SelectItem value={field.value}>{field.value} (historique)</SelectItem>}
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
