import { useEffect, useRef } from "react";
import type { Convention } from "@workspace/api-client-react";
import { calculerEcheance } from "@/lib/echeances";
import type { DetailForm } from "./use-convention-draft";

export function useConventionDeadline(
  form: DetailForm,
  convention: Convention | undefined,
  canEdit: boolean,
  ready: boolean,
) {
  const champsModifies = form.formState.dirtyFields;
  const [nature, dateVisa, dernierComite, frequenceReunions] = form.watch([
    "nature",
    "dateVisa",
    "dernierComite",
    "frequenceReunions",
  ]);
  const calculTheorique = canEdit
    ? calculerEcheance({ nature, dateVisa, dernierComite, frequenceReunions })
    : null;
  const sourcesModifiees = !!(
    champsModifies.dernierComite ||
    (dernierComite ? champsModifies.frequenceReunions : champsModifies.nature || champsModifies.dateVisa)
  );
  const dateEnregistree = convention?.prochaineEcheance?.split("T")[0] ?? null;
  const dateHistoriqueManuelle = !!(
    calculTheorique &&
    dateEnregistree &&
    dateEnregistree !== calculTheorique.date &&
    !sourcesModifiees
  );
  const echeanceCalculee = dateHistoriqueManuelle ? null : calculTheorique;
  const derniereEcheanceAutomatique = useRef<string | null>(null);
  const brouillonEcheanceManuelle = useRef<string | null | undefined>(undefined);
  const etaitHistorique = useRef(false);

  useEffect(() => {
    if (!canEdit || !convention || !ready) return;
    const ancienneDateAutomatique = derniereEcheanceAutomatique.current;
    if (dateHistoriqueManuelle) {
      if (ancienneDateAutomatique && form.getValues("prochaineEcheance") === ancienneDateAutomatique) {
        const dateARestaurer =
          brouillonEcheanceManuelle.current === undefined ? dateEnregistree : brouillonEcheanceManuelle.current;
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
  }, [canEdit, convention, dateEnregistree, dateHistoriqueManuelle, echeanceCalculee?.date, form, ready]);

  return { nature, dernierComite, echeanceCalculee, calculTheorique, dateHistoriqueManuelle };
}
