import type { ConventionInput, ConventionUpdate } from "@workspace/api-client-react";
import type { ConventionCreateValues } from "./convention-create-schema";
import type { ConventionDetailValues } from "./convention-detail-schema";
import { calculerEcheance, type EcheanceCalculee } from "./echeances";
import { dateCalendaireValide, natureAvancementEligible, parseTaux } from "./avancement-physique";
import { versApi } from "./suivi-financier";
import { versApiVersements } from "./situation-versements";

// Un champ facultatif vidé efface la valeur. Un champ absent reste absent.
function normalizeFields<T extends ConventionInput>(values: T) {
  const { nomConvention, objetConventionFr, session, ...optional } = values;
  const fields = { ...optional };
  for (const [key, value] of Object.entries(fields)) {
    if (value === "") Object.assign(fields, { [key]: null });
  }
  return { ...fields, nomConvention, objetConventionFr, session };
}

export function createPayload(values: ConventionCreateValues): ConventionInput {
  const payload = normalizeFields(values);
  const deadline = calculerEcheance(values);
  if (deadline) payload.prochaineEcheance = deadline.date;
  return payload;
}

export function updatePayload(
  data: ConventionDetailValues,
  version: number,
  paymentsChanged: boolean,
  deadline: EcheanceCalculee | null,
): ConventionUpdate | null {
  const { suiviFinancier, situationVersements, avancementPhysiqueAjoute: av, ...fields } = data;
  const payload: ConventionUpdate = {
    ...normalizeFields(fields),
    version,
    suiviFinancier: versApi(suiviFinancier),
  };
  // Omission et suppression explicite sont distinctes pour les versements historiques.
  if (paymentsChanged) payload.situationVersements = versApiVersements(situationVersements);
  if (deadline) payload.prochaineEcheance = deadline.date;
  if (av) {
    const taux = parseTaux(av.taux);
    if (!natureAvancementEligible(data.nature) || taux === null || !dateCalendaireValide(av.dateConstat))
      return null;
    payload.avancementPhysiqueAjoute = {
      dateConstat: av.dateConstat,
      taux,
      commentaire: av.commentaire.trim() || null,
    };
  }
  return payload;
}
