import { useState, type FormEvent } from "react";
import { api, errorMessage } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const passwordPattern = String.raw`(?=.*[A-Z])(?=.*[a-z])(?=.*(?:[0-9]|[\x21-\x2F\x3A-\x40\x5B-\x60\x7B-\x7E])).{8,1024}`;
const passwordPolicyMessage = "8 caractères minimum, avec une majuscule, une minuscule et un chiffre ou caractère spécial.";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function ChangePasswordDialog({ open, onOpenChange }: Props) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);

  function handleOpenChange(nextOpen: boolean) {
    if (busy && !nextOpen) return;
    onOpenChange(nextOpen);
    if (!nextOpen) {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmation("");
      setError("");
      setSuccess("");
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");

    if (newPassword !== confirmation) {
      setError("La confirmation ne correspond pas au nouveau mot de passe.");
      return;
    }
    if (currentPassword === newPassword) {
      setError("Le nouveau mot de passe doit être différent de l’actuel.");
      return;
    }

    setBusy(true);
    try {
      await api<void>("/auth/password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmation("");
      setSuccess("Mot de passe modifié. Vos autres sessions ont été déconnectées.");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Changer mon mot de passe</DialogTitle>
          <DialogDescription>
            Saisissez votre mot de passe actuel, puis choisissez-en un nouveau.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="current-password" className="text-sm font-medium">Mot de passe actuel</label>
            <Input
              id="current-password"
              type="password"
              autoComplete="current-password"
              required
              minLength={1}
              maxLength={1024}
              value={currentPassword}
              onChange={event => setCurrentPassword(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="new-password" className="text-sm font-medium">Nouveau mot de passe</label>
            <Input
              id="new-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={1024}
              pattern={passwordPattern}
              title={passwordPolicyMessage}
              value={newPassword}
              onChange={event => setNewPassword(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="confirm-password" className="text-sm font-medium">Confirmer le nouveau mot de passe</label>
            <Input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={1024}
              value={confirmation}
              onChange={event => setConfirmation(event.target.value)}
            />
          </div>
          <p className="text-xs text-muted-foreground">{passwordPolicyMessage} Le nouveau mot de passe doit être différent de l’identifiant.</p>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {success && <p role="status" className="text-sm text-emerald-700">{success}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => handleOpenChange(false)}>Fermer</Button>
            <Button type="submit" disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
