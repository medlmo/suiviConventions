import type { Convention } from "@workspace/api-client-react";
import {
  versBrouillon as financialDraftFromApi,
} from "@/components/suivi-financier-editor";
import {
  versBrouillonVersements as paymentDraftFromApi,
} from "@/components/situation-versements-volet";
import type { ConventionDetailInput } from "@/lib/convention-detail-schema";

export type DraftField = keyof ConventionDetailInput;

function stringValues(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  return typeof value === "string" && value.length > 0 ? [value] : [];
}

export function draftValuesFromConvention(convention: Convention): ConventionDetailInput {
  return {
    nomConvention: convention.nomConvention,
    objetConventionFr: convention.objetConventionFr ?? "",
    rattachement: convention.rattachement ?? null,
    responsableProjet: convention.responsableProjet ?? null,
    typeSession: convention.typeSession ?? null,
    session: convention.session?.split("T")[0] || "",
    dateVisa: convention.dateVisa?.split("T")[0] || null,
    statutConvention: convention.statutConvention ?? null,
    decision: convention.decision ?? null,
    competence: convention.competence ?? null,
    nature: convention.nature ?? null,
    initiateur: convention.initiateur ?? null,
    secteur: convention.secteur ?? null,
    presidenceComite: convention.presidenceComite ?? null,
    membresComite: convention.membresComite ?? null,
    frequenceReunions: convention.frequenceReunions ?? null,
    dernierComite: convention.dernierComite?.split("T")[0] || null,
    dernierComiteNote: convention.dernierComiteNote ?? null,
    prochaineEcheance: convention.prochaineEcheance?.split("T")[0] || null,
    prochaineEcheanceNote: convention.prochaineEcheanceNote ?? null,
    pv: convention.pv ?? null,
    enveloppeBudgetaire: convention.enveloppeBudgetaire ?? null,
    contributionRegion: convention.contributionRegion ?? null,
    natureFonds: convention.natureFonds ?? null,
    porteurProjet: convention.porteurProjet ?? null,
    maitriseOuvrage: stringValues(convention.maitriseOuvrage),
    maitriseOuvrageDeleguee: stringValues(convention.maitriseOuvrageDeleguee),
    partenaires: stringValues(convention.partenaires),
    provincesPrefectures: stringValues(convention.provincesPrefectures),
    communes: stringValues(convention.communes),
    documentConvention: convention.documentConvention ?? null,
    documentsAjoutes: [],
    documentsRetires: [],
    commentaires: convention.commentaires ?? null,
    suiviFinancier: financialDraftFromApi(convention.suiviFinancier),
    situationVersements: paymentDraftFromApi(convention.situationVersements),
    avancementPhysiqueAjoute: null,
  };
}

function valuesEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function changedFieldsSince(base: ConventionDetailInput, draft: ConventionDetailInput): DraftField[] {
  return (Object.keys(base) as DraftField[]).filter(field => !valuesEqual(base[field], draft[field]));
}

export function conflictingFields(
  base: ConventionDetailInput,
  latest: ConventionDetailInput,
  draft: ConventionDetailInput,
): DraftField[] {
  return changedFieldsSince(base, draft).filter(field =>
    !valuesEqual(base[field], latest[field]) && !valuesEqual(draft[field], latest[field]));
}
