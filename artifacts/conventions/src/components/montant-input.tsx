import { normaliserSaisieMontant, parseMontant } from "@/lib/suivi-financier";
import * as React from "react";
import { Input } from "@/components/ui/input";

type MontantInputProps = Omit<
  React.ComponentProps<"input">,
  "type" | "value" | "defaultValue" | "onChange" | "pattern"
> & {
  value?: string | number | null;
  onChange: (value: string) => void;
};

function formaterMontant(value: string | number | null | undefined): string {
  const texte = normaliserSaisieMontant(String(value ?? ""));
  if (!/^\d{1,13}(?:\.\d{0,2})?$/.test(texte)) return texte;
  const [entier, decimales] = texte.split(".");
  const groupe = entier!.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return decimales === undefined ? groupe : groupe + "," + decimales;
}

function positionCurseur(value: string, caracteresAvant: number): number {
  if (caracteresAvant === 0) return 0;

  let caracteresComptes = 0;
  for (let index = 0; index < value.length; index += 1) {
    if (value[index] !== " ") caracteresComptes += 1;
    if (caracteresComptes === caracteresAvant) {
      let position = index + 1;
      while (value[position] === " ") position += 1;
      return position;
    }
  }
  return value.length;
}

export const MontantInput = React.forwardRef<HTMLInputElement, MontantInputProps>(
  ({ value, onChange, onBlur, ...props }, forwardedRef) => {
    const inputRef = React.useRef<HTMLInputElement>(null);
    const valeurFormatee = formaterMontant(value);
    const [affichage, setAffichage] = React.useState(valeurFormatee);

    React.useImperativeHandle(forwardedRef, () => inputRef.current!, []);
    React.useEffect(() => {
      setAffichage(valeurFormatee);
    }, [valeurFormatee]);

    const positionDemandee = React.useRef<number | null>(null);
    React.useLayoutEffect(() => {
      const input = inputRef.current;
      const position = positionDemandee.current;
      if (input && position !== null && document.activeElement === input) {
        input.setSelectionRange(position, position);
      }
      positionDemandee.current = null;
    });

    const appliquer = (brut: string, curseur: number) => {
      const normalise = normaliserSaisieMontant(brut);
      const formate = formaterMontant(normalise);
      const avant = brut.slice(0, curseur).replace(/[ \u00a0\u202f]/g, "").length;
      const position = formate === brut ? curseur : positionCurseur(formate, avant);
      positionDemandee.current = position;
      setAffichage(formate);
      onChange(normalise);
    };

    const gererChangement = (event: React.ChangeEvent<HTMLInputElement>) => {
      const brut = event.currentTarget.value;
      const curseur = event.currentTarget.selectionStart ?? brut.length;
      const action = event.nativeEvent as InputEvent;
      // Seuls les espaces de présentation d'une saisie déjà valide sont recalculés.
      const editionSimple = action.inputType?.startsWith("delete") ||
        (action.inputType === "insertText" && /^[0-9.,]$/.test(action.data ?? ""));
      if (editionSimple && /^\d{1,3}(?: \d{3})+(?:,\d{0,2})?$/.test(affichage)) {
        appliquer(brut.replace(/ /g, ""), brut.slice(0, curseur).replace(/ /g, "").length);
      } else {
        appliquer(brut, curseur);
      }
    };

    // Lire le presse-papiers avant que le navigateur ne fusionne les lignes Excel.
    const coller = (event: React.ClipboardEvent<HTMLInputElement>) => {
      event.preventDefault();
      const texte = event.clipboardData.getData("text/plain");
      if (!texte) return;
      const champ = event.currentTarget;
      const debut = champ.selectionStart ?? champ.value.length;
      const fin = champ.selectionEnd ?? debut;
      const visible = texte.replace(/\r\n?|\n/g, "↵").replace(/\t/g, "⇥");
      appliquer(champ.value.slice(0, debut) + visible + champ.value.slice(fin), debut + visible.length);
    };
    const invalide = affichage !== "" && parseMontant(affichage) === null && !/^\d{1,3}(?: \d{3})*,$/.test(affichage);
    const erreurId = React.useId();

    return (
      <>
        <Input
          {...props}
          ref={inputRef}
          type="text"
          inputMode="decimal"
          pattern="[0-9 ]*(,[0-9]{0,2})?"
          title="Saisissez un montant positif ou nul avec deux décimales maximum."
          value={affichage}
          onChange={gererChangement}
          onPaste={coller}
          onDrop={(event) => event.preventDefault()}
          aria-invalid={invalide || props["aria-invalid"]}
          aria-describedby={invalide ? erreurId : props["aria-describedby"]}
          onBlur={onBlur}
        />
        {invalide && <span id={erreurId} role="alert" className="block text-sm text-destructive">
          Montant invalide. Saisissez un seul montant, par exemple 1 234,56.
        </span>}
      </>
    );
  },
);

MontantInput.displayName = "MontantInput";
