import * as z from "zod";

// An empty amount must clear the field, not be coerced to zero.
export const montantOptionnel = z.union([z.string(), z.number(), z.null()])
  .transform((value) => (value === "" || value === null ? null : value))
  .pipe(z.coerce.number<string | number | null>().nonnegative().nullable())
  .optional();
