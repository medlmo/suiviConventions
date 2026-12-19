import { Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { useConventionActions } from "./use-convention-actions";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type Actions = ReturnType<typeof useConventionActions>;

export function ConventionActions({
  actions,
  onDelete,
  toolbar = false,
}: {
  actions: Actions;
  onDelete: () => void;
  toolbar?: boolean;
}) {
  return (
    <>
      <Button type="button" variant="destructive" size="sm" onClick={onDelete} disabled={actions.deleteDisabled}>
        <Trash2 className="w-4 h-4 mr-2" />
        Supprimer
      </Button>
      <Button
        type={toolbar ? "button" : "submit"}
        size={toolbar ? "sm" : "default"}
        onClick={toolbar ? actions.submit : undefined}
        disabled={actions.saveDisabled}
      >
        <Save className="w-4 h-4 mr-2" />
        {actions.saving ? "Enregistrement..." : "Enregistrer"}
      </Button>
    </>
  );
}

export function DeleteConventionDialog({
  title,
  open,
  onOpenChange,
  actions,
}: {
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions: Actions;
}) {
  const { handleDelete, isDeleting, deleteDisabled } = actions;
  return (
    <AlertDialog
      open={open}
      onOpenChange={(open) => {
        if (!deleteDisabled) onOpenChange(open);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Supprimer cette convention ?</AlertDialogTitle>
          <AlertDialogDescription>
            La convention « {title} » sera retirée du suivi. La fiche ne sera plus visible, mais une trace restera
            dans le journal d'administration.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isDeleting}>Annuler</AlertDialogCancel>
          <Button type="button" variant="destructive" onClick={handleDelete} disabled={deleteDisabled}>
            {isDeleting ? "Suppression..." : "Supprimer la convention"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
