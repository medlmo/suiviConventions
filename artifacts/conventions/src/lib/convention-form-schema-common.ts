import { MONTANT_MAX } from "../../../../lib/convention-domain/src/finances.ts";
import * as z from "zod";

const montantNumerique = z.number()
  .finite()
  .min(0, "Le montant doit être positif ou nul.")
  .max(MONTANT_MAX, "Le montant ne peut pas dépasser 9 999 999 999 999,99 MAD.")
  .refine(value => Number(value.toFixed(2)) === value, "Le montant doit comporter deux décimales maximum.");

const montantTexte = z.string()
  .regex(/^\d+(?:[.,]\d{1,2})?$/, "Saisissez un montant positif ou nul avec deux décimales maximum.")
  .transform(value => Number(value.replace(",", ".")))
  .pipe(montantNumerique);

// Une chaîne réellement vide efface le champ ; espaces, booléens et décimales
// excédentaires sont refusés au lieu d'être convertis implicitement en nombre.
export const montantOptionnel = z.union([z.string(), z.number(), z.null()])
  .transform(value => value === "" ? null : value)
  .pipe(z.union([montantTexte, montantNumerique]).nullable())
  .optional();
