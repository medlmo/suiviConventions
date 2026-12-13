import type { ConventionDetailInput } from "@/lib/convention-detail-schema";
import type { DraftField } from "@/lib/convention-detail-draft";
import { formatProvincePrefectureName } from "@/lib/territory-display";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type ConflictChoice = "draft" | "server";

type Props = {
  open: boolean;
  conflicts: DraftField[];
  draft: ConventionDetailInput;
  latest: ConventionDetailInput;
  choices: Partial<Record<DraftField, ConflictChoice>>;
  disabled?: boolean;
  onOpenChange: (open: boolean) => void;
  onChoice: (field: DraftField, choice: ConflictChoice) => void;
  onContinue: () => void;
};

const fieldLabels: Partial<Record<DraftField, string>> = {
  nomConvention: "Intitulé de la convention en arabe",
  objetConventionFr: "Intitulé de la convention en français",
  rattachement: "Rattachement",
  responsableProjet: "Responsable du projet",
  typeSession: "Type de session",
  session: "Date de session",
  dateVisa: "Date de visa",
  statutConvention: "Statut",
  decision: "Décision",
  competence: "Compétence",
  nature: "Nature du projet",
  initiateur: "Initiateur",
  secteur: "Secteur",
  presidenceComite: "Présidence du comité",
  membresComite: "Membres du comité",
  frequenceReunions: "Fréquence des réunions",
  dernierComite: "Date du dernier comité",
  dernierComiteNote: "Mention du dernier comité",
  prochaineEcheance: "Prochaine échéance",
  prochaineEcheanceNote: "Mention de la prochaine échéance",
  pv: "Procès-verbal",
  enveloppeBudgetaire: "Enveloppe budgétaire",
  contributionRegion: "Contribution de la Région",
  natureFonds: "Nature des fonds",
  porteurProjet: "Porteur du projet",
  maitriseOuvrage: "Maîtrise d’ouvrage",
  maitriseOuvrageDeleguee: "Maîtrise d’ouvrage déléguée",
  partenaires: "Partenaires",
  provincesPrefectures: "Provinces et préfectures",
  communes: "Communes",
  documentConvention: "Document de la convention",
  documentsAjoutes: "Documents ajoutés",
  documentsRetires: "Documents retirés",
  commentaires: "Commentaires",
  suiviFinancier: "Montage financier",
  situationVersements: "Situation des versements",
  avancementPhysiqueAjoute: "Constat d’avancement physique",
};

function displayValue(value: unknown, field: DraftField): string {
  if (value === null || value === undefined || value === "") return "Aucune valeur";
  const text = field === "provincesPrefectures" && Array.isArray(value)
    ? value.map(name => typeof name === "string" ? formatProvincePrefectureName(name) : String(name)).join(", ")
    : typeof value === "string" ? value : JSON.stringify(value);
  return text.length > 320 ? `${text.slice(0, 317)}…` : text;
}

export function ConventionConflictDialog({
  open,
  conflicts,
  draft,
  latest,
  choices,
  disabled = false,
  onOpenChange,
  onChoice,
  onContinue,
}: Props) {
  const choicesComplete = conflicts.every(field => choices[field] !== undefined);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>La convention a changé</DialogTitle>
          <DialogDescription>
            Votre brouillon est conservé. Pour chaque champ modifié aussi par un autre utilisateur,
            choisissez la valeur à garder avant de reprendre la modification.
          </DialogDescription>
        </DialogHeader>
        {conflicts.length === 0 ? (
          <p className="rounded-md bg-muted p-4 text-sm">
            Aucun champ modifié en même temps. Vos modifications peuvent être reprises sur la version actuelle.
          </p>
        ) : (
          <div className="max-h-[55vh] space-y-4 overflow-y-auto pe-1">
            {conflicts.map(field => (
              <fieldset key={field} className="space-y-2 rounded-md border p-3">
                <legend className="px-1 text-sm font-semibold">{fieldLabels[field] ?? field}</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {([
                    ["draft", "Garder mon brouillon", draft[field]],
                    ["server", "Garder la valeur actuelle", latest[field]],
                  ] as const).map(([choice, label, value]) => (
                    <label
                      key={choice}
                      className={`flex cursor-pointer gap-2 rounded-md border p-3 text-sm ${
                        choices[field] === choice ? "border-primary bg-primary/5" : "border-border"
                      }`}
                    >
                      <input
                        type="radio"
                        name={`conflict-${field}`}
                        value={choice}
                        checked={choices[field] === choice}
                        onChange={() => onChoice(field, choice)}
                      />
                      <span className="min-w-0">
                        <span className="block font-medium">{label}</span>
                        <span className="mt-1 block break-words text-muted-foreground">
                          {displayValue(value, field)}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Fermer
          </Button>
          <Button
            type="button"
            disabled={disabled || !choicesComplete}
            onClick={onContinue}
          >
            Reprendre mon brouillon
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
