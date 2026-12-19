import { doesContributionExceedBudget } from "../../../../lib/convention-domain/src/finances.ts";
import * as z from "zod";
import { montantOptionnel } from "./convention-form-schema-common";

export const conventionCreateSchema = z.object({
  nomConvention: z.string().min(1, "Le nom est requis"),
  objetConventionFr: z.string().trim().min(1, "L’objet de la convention en français est obligatoire"),
  rattachement: z.string().nullable().optional()
    .refine(value => typeof value === "string" && value.trim().length > 0, "Le rattachement est obligatoire"),
  responsableProjet: z.string().nullable().optional()
    .refine(value => typeof value === "string" && value.trim().length > 0, "Le responsable du projet est obligatoire"),
  typeSession: z.enum(["Ordinaire", "Extraordinaire"]).nullable().optional(),
  session: z.string().min(1, "La date de session est obligatoire"),
  dateVisa: z.string().nullable().optional(),
  statutConvention: z.string().nullable().optional(),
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
  commentaires: z.string().nullable().optional(),
}).superRefine((values, context) => {
  if (doesContributionExceedBudget(values.enveloppeBudgetaire, values.contributionRegion)) {
    context.addIssue({
      code: "custom",
      path: ["contributionRegion"],
      message: "La contribution de la Région ne peut pas dépasser l'enveloppe budgétaire.",
    });
  }
});

export type ConventionCreateInput = z.input<typeof conventionCreateSchema>;
export type ConventionCreateValues = z.output<typeof conventionCreateSchema>;
