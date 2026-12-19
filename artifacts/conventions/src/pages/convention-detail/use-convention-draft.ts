import { useEffect, useState } from "react";
import { useForm, type UseFormReturn } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { Convention } from "@workspace/api-client-react";
import {
  conventionDetailSchema,
  type ConventionDetailInput,
  type ConventionDetailValues,
} from "@/lib/convention-detail-schema";
import {
  changedFieldsSince,
  conflictingFields,
  draftValuesFromConvention,
  type DraftField,
} from "@/lib/convention-detail-draft";

export type DetailForm = UseFormReturn<ConventionDetailInput, unknown, ConventionDetailValues>;

// La page remonte l’éditeur à chaque changement d’identifiant.
export function useConventionDraft(fetchedConvention: Convention | undefined, uploadsEnCours: number) {
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [writeConflict, setWriteConflict] = useState(false);
  const [conflictDialogOpen, setConflictDialogOpen] = useState(false);
  const [conflictChoices, setConflictChoices] = useState<Partial<Record<DraftField, "draft" | "server">>>({});
  const [baseConvention, setBaseConvention] = useState<Convention | null>(null);
  const [baseValues, setBaseValues] = useState<ConventionDetailInput | null>(null);
  const newerConvention =
    fetchedConvention && baseConvention && fetchedConvention.version > baseConvention.version
      ? fetchedConvention
      : null;
  const convention = newerConvention ?? baseConvention ?? fetchedConvention;
  const hasConflict = writeConflict || !!newerConvention;
  const form = useForm<ConventionDetailInput, unknown, ConventionDetailValues>({
    resolver: zodResolver(conventionDetailSchema),
    defaultValues: {
      nomConvention: "",
      natureFonds: null,
    },
  });
  const hasDraft = form.formState.isDirty;

  function acceptVersion(record: Convention) {
    const values = draftValuesFromConvention(record);
    setBaseConvention(record);
    setBaseValues(values);
    form.reset(values);
    setWriteConflict(false);
    setConflictChoices({});
    setConflictDialogOpen(false);
  }

  function reportConflict() {
    setWriteConflict(true);
    setConflictChoices({});
    setConflictDialogOpen(false);
    setDeleteDialogOpen(false);
  }

  useEffect(() => {
    if (!fetchedConvention) return;
    if (baseConvention && fetchedConvention.version <= baseConvention.version) return;
    if (baseConvention && hasDraft) {
      reportConflict();
      return;
    }
    acceptVersion(fetchedConvention);
  }, [fetchedConvention, baseConvention, hasDraft, form]);

  const latestValues = newerConvention ? draftValuesFromConvention(newerConvention) : null;
  const conflictingDraftFields =
    baseValues && latestValues ? conflictingFields(baseValues, latestValues, form.getValues()) : [];

  const resumeDraft = () => {
    if (!newerConvention || !latestValues || !baseValues || uploadsEnCours > 0) return;
    const draftValues = form.getValues();
    const changedFields = changedFieldsSince(baseValues, draftValues);
    const fieldsInConflict = conflictingFields(baseValues, latestValues, draftValues);
    const preservedValues = changedFields
      .filter((field) => !fieldsInConflict.includes(field) || conflictChoices[field] === "draft")
      .map((field) => {
        const value =
          field === "documentsRetires"
            ? (draftValues.documentsRetires ?? []).filter((objectPath) =>
                (newerConvention.documents ?? []).some((document) => document.objectPath === objectPath),
              )
            : draftValues[field];
        return [field, value] as const;
      });

    acceptVersion(newerConvention);
    for (const [field, value] of preservedValues) {
      if (JSON.stringify(latestValues[field]) !== JSON.stringify(value)) {
        form.setValue(field, value as never, { shouldDirty: true });
      }
    }
  };

  const currentDraftValues = form.getValues();
  return {
    form,
    baseConvention,
    convention,
    hasConflict,
    newerConvention,
    acceptVersion,
    reportConflict,
    deleteDialogOpen,
    setDeleteDialogOpen,
    setConflictDialogOpen,
    conflictDialog: {
      open: conflictDialogOpen,
      conflicts: conflictingDraftFields,
      draft: currentDraftValues,
      latest: latestValues ?? baseValues ?? currentDraftValues,
      choices: conflictChoices,
      onOpenChange: setConflictDialogOpen,
      onChoice: (field: DraftField, choice: "draft" | "server") =>
        setConflictChoices((current) => ({ ...current, [field]: choice })),
      onContinue: resumeDraft,
    },
  };
}
