import type { Convention } from "@workspace/api-client-react";
import { Wallet, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SuiviFinancierEditor } from "@/components/suivi-financier-editor";
import { AvancementPhysiqueVolet } from "@/components/avancement-physique-volet";
import { SituationVersementsVolet } from "@/components/situation-versements-volet";
import { natureAvancementEligible } from "@/lib/avancement-physique";
import type { DetailForm } from "./use-convention-draft";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";

export function ConventionTitleFields({ form }: { form: DetailForm }) {
  return (
    <Card className="border-t-4 border-t-primary shadow-md bg-card">
      <CardContent className="pt-6">
        <FormField
          control={form.control}
          name="nomConvention"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-sm font-bold uppercase tracking-wider text-primary">
                Intitulé de la convention (arabe)
              </FormLabel>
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
              <FormLabel className="text-sm font-bold uppercase tracking-wider text-primary">
                Intitulé de la convention (français) *
              </FormLabel>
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
  );
}

function collecterMessages(erreur: unknown): string[] {
  if (!erreur || typeof erreur !== "object") return [];
  const e = erreur as { message?: unknown; types?: Record<string, unknown> };
  const propres = typeof e.message === "string" && e.message ? [e.message] : [];
  return [
    ...propres,
    ...Object.entries(erreur)
      .filter(([k]) => k !== "message" && k !== "ref" && k !== "type")
      .flatMap(([, v]) => collecterMessages(v)),
  ];
}

export function ConventionTrackingFields({
  form,
  convention,
  canEdit,
  hasConflict,
}: {
  form: DetailForm;
  convention: Convention;
  canEdit: boolean;
  hasConflict: boolean;
}) {
  const nature = form.watch("nature");
  return (
    <>
      <Card id="suivi-financier" className="shadow-sm scroll-mt-6">
        <CardHeader className="bg-muted/30 pb-4">
          <CardTitle className="flex items-center gap-2 text-lg">
            <Wallet className="w-5 h-5 text-secondary" />
            Montage financier
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-6">
          <FormField
            control={form.control}
            name="suiviFinancier"
            render={({ field }) => (
              <SuiviFinancierEditor
                value={field.value ?? { annees: [], lignes: [] }}
                onChange={(v) =>
                  form.setValue("suiviFinancier", v, {
                    shouldDirty: true,
                    shouldValidate: form.formState.isSubmitted,
                  })
                }
                partenairesEligibles={form.watch("partenaires") ?? []}
                readOnly={!canEdit || hasConflict}
                erreurs={[...new Set(collecterMessages(form.formState.errors.suiviFinancier))]}
              />
            )}
          />
        </CardContent>
      </Card>
      <FormField
        control={form.control}
        name="situationVersements"
        render={({ field }) => (
          <SituationVersementsVolet
            value={field.value ?? []}
            onChange={(v) =>
              form.setValue("situationVersements", v, {
                shouldDirty: true,
                shouldValidate: form.formState.isSubmitted,
              })
            }
            partenaires={form.watch("partenaires") ?? []}
            contributionsPartenaires={form.watch("suiviFinancier")?.lignes ?? []}
            contributionRegion={form.watch("contributionRegion")}
            readOnly={!canEdit || hasConflict}
            erreurs={[...new Set(collecterMessages(form.formState.errors.situationVersements))]}
          />
        )}
      />
      {natureAvancementEligible(nature) ? (
        <FormField
          control={form.control}
          name="avancementPhysiqueAjoute"
          render={({ field }) => {
            const e = form.formState.errors.avancementPhysiqueAjoute as
              Record<string, { message?: string }> | undefined;
            return (
              <AvancementPhysiqueVolet
                historique={convention.avancementPhysiqueHistorique ?? []}
                brouillon={canEdit ? (field.value ?? null) : null}
                onChange={(v) =>
                  form.setValue("avancementPhysiqueAjoute", v, {
                    shouldDirty: true,
                    shouldValidate: form.formState.isSubmitted,
                  })
                }
                readOnly={!canEdit || hasConflict}
                erreurs={{
                  dateConstat: e?.dateConstat?.message,
                  taux: e?.taux?.message,
                  commentaire: e?.commentaire?.message,
                }}
              />
            );
          }}
        />
      ) : canEdit && form.watch("avancementPhysiqueAjoute") ? (
        <div
          id="avancement-physique-alerte"
          role="alert"
          className="scroll-mt-6 rounded-lg border border-destructive/30 bg-destructive/5 p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <span className="flex items-start gap-2 text-sm text-destructive">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            Un constat d'avancement physique non enregistré est en attente, mais la nature du projet ne le permet
            plus. Annulez-le ou rétablissez la nature Infrastructure ou Prestations pour enregistrer.
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="button-annuler-avancement-ineligible"
            onClick={() =>
              form.setValue("avancementPhysiqueAjoute", null, {
                shouldDirty: true,
                shouldValidate: form.formState.isSubmitted,
              })
            }
          >
            Annuler le constat en attente
          </Button>
        </div>
      ) : null}
    </>
  );
}
