import { doesContributionExceedBudget, isValidYear } from "../../../../lib/convention-domain/src/finances.ts";
import * as z from "zod";
import {
  COMMENTAIRE_MAX,
  dateCalendaireValide,
  natureAvancementEligible,
  parseTaux,
} from "./avancement-physique";
import { erreursVersements } from "./situation-versements";
import { parseMontant } from "./suivi-financier";
import { montantOptionnel } from "./convention-form-schema-common";

export const conventionDetailSchema = z.object({
  nomConvention: z.string().min(1, "Le nom est requis"),
  objetConventionFr: z.string().trim().min(1, "L’objet de la convention en français est obligatoire"),
  rattachement: z.string().nullable().optional(),
  responsableProjet: z.string().nullable().optional(),
  typeSession: z.enum(["Ordinaire", "Extraordinaire"]).nullable().optional(),
  session: z.string().min(1, "La date de session est obligatoire"),
  dateVisa: z.string().nullable().optional(),
  statutConvention: z.string().nullable().optional(),
  decision: z.string().nullable().optional(),
  competence: z.string().nullable().optional(),
  nature: z.string().nullable().optional(),
  initiateur: z.string().nullable().optional(),
  secteur: z.string().nullable().optional(),
  presidenceComite: z.string().nullable().optional(),
  membresComite: z.string().nullable().optional(),
  frequenceReunions: z.string().nullable().optional(),
  dernierComite: z.string().nullable().optional(),
  dernierComiteNote: z.string().nullable().optional(),
  prochaineEcheance: z.string().nullable().optional(),
  prochaineEcheanceNote: z.string().nullable().optional(),
  pv: z.string().nullable().optional(),
  enveloppeBudgetaire: montantOptionnel,
  contributionRegion: montantOptionnel,
  natureFonds: z.string().nullable().optional(),
  porteurProjet: z.string().nullable().optional(),
  maitriseOuvrage: z.array(z.string()).nullable().optional(),
  maitriseOuvrageDeleguee: z.array(z.string()).nullable().optional(),
  partenaires: z.array(z.string()).nullable().optional(),
  provincesPrefectures: z.array(z.string()).nullable().optional(),
  communes: z.array(z.string()).nullable().optional(),
  documentConvention: z.string().nullable().optional(),
  documentsAjoutes: z.array(z.object({
    objectPath: z.string(),
    name: z.string(),
    type: z.enum(["convention", "avenant", "pv"]),
    datePvComite: z.string().nullable().optional(),
  })).max(50).default([]),
  documentsRetires: z.array(z.string()).max(500).default([]),
  commentaires: z.string().nullable().optional(),
  suiviFinancier: z.object({
    annees: z.array(z.number()).max(301),
    lignes: z.array(z.object({ partenaire: z.string(), montants: z.record(z.string(), z.string()) })).max(500),
  }).default({ annees: [], lignes: [] }),
  situationVersements: z.array(z.object({
    montantHistorique: z.number().positive().optional(),
    annee: z.number(),
    partenaire: z.string(),
    tranches: z.array(z.object({
      montant: z.string(),
      dateVersement: z.string(),
    })).max(100),
  })).max(301).default([]),
  avancementPhysiqueAjoute: z.object({
    dateConstat: z.string(),
    taux: z.string(),
    commentaire: z.string(),
  }).nullable().default(null),
}).superRefine((values, context) => {
  for (const message of erreursVersements(values.situationVersements)) {
    context.addIssue({ code: "custom", path: ["situationVersements"], message });
  }
  const progress = values.avancementPhysiqueAjoute;
  if (progress) {
    if (!natureAvancementEligible(values.nature)) context.addIssue({ code: "custom", path: ["avancementPhysiqueAjoute", "racine"], message: "Un constat d'avancement physique est en attente alors que la nature du projet ne le permet plus : annulez-le ou rétablissez la nature." });
    if (!dateCalendaireValide(progress.dateConstat)) context.addIssue({ code: "custom", path: ["avancementPhysiqueAjoute", "dateConstat"], message: "Saisissez une date de constat valide." });
    if (!progress.taux.trim()) context.addIssue({ code: "custom", path: ["avancementPhysiqueAjoute", "taux"], message: "Le taux est requis." });
    else if (parseTaux(progress.taux) === null) context.addIssue({ code: "custom", path: ["avancementPhysiqueAjoute", "taux"], message: "Taux entre 0 et 100, 2 décimales maximum." });
    if (progress.commentaire.length > COMMENTAIRE_MAX) context.addIssue({ code: "custom", path: ["avancementPhysiqueAjoute", "commentaire"], message: `Commentaire limité à ${COMMENTAIRE_MAX} caractères.` });
  }
  const suivi = values.suiviFinancier;
  const addError = (message: string) => context.addIssue({ code: "custom", path: ["suiviFinancier"], message });
  if (suivi.annees.some((year) => !isValidYear(year))) addError("Les années doivent être des entiers entre 1900 et 2200.");
  if (new Set(suivi.annees).size !== suivi.annees.length) addError("Une année est présente plusieurs fois.");
  const eligiblePartners = values.partenaires ?? [];
  const seen = new Set<string>();
  suivi.lignes.forEach((line) => {
    if (!line.partenaire) addError("Une ligne n'a pas de partenaire.");
    else if (!eligiblePartners.includes(line.partenaire)) addError(`« ${line.partenaire} » ne figure plus parmi les partenaires de la fiche : réaffectez ou retirez la ligne.`);
    if (line.partenaire && seen.has(line.partenaire)) addError(`« ${line.partenaire} » apparaît sur plusieurs lignes.`);
    seen.add(line.partenaire);
    for (const year of suivi.annees) {
      const raw = line.montants[String(year)] ?? "";
      if (raw && parseMontant(raw) === null) addError(`Montant invalide pour « ${line.partenaire || "ligne sans partenaire"} » en ${year} (positif ou nul, 2 décimales, 9 999 999 999 999,99 maximum).`);
    }
  });
  if (doesContributionExceedBudget(values.enveloppeBudgetaire, values.contributionRegion)) {
    context.addIssue({
      code: "custom",
      path: ["contributionRegion"],
      message: "La contribution de la Région ne peut pas dépasser l'enveloppe budgétaire.",
    });
  }
});

export type ConventionDetailInput = z.input<typeof conventionDetailSchema>;
export type ConventionDetailValues = z.output<typeof conventionDetailSchema>;
