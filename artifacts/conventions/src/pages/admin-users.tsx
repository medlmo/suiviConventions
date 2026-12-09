import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Pencil, KeyRound, UserRound, Shield, Search, Trash2, RefreshCw, Eye, EyeOff } from "lucide-react";
import { api, errorMessage, roleLabels, type AdminUser, type Role, useAuth } from "@/hooks/use-auth";
import { useReferenceData } from "@/hooks/use-reference-data";
import { DIRECTION_GENERALE_SERVICES } from "@workspace/organisation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type FormData = { username: string; email: string; password: string; role: Role; direction: string; division: string; service: string };
type Confirmation = { kind: "toggle" | "delete"; user: AdminUser };
const PASSWORD_PATTERN = String.raw`(?=.*[A-Z])(?=.*[a-z])(?=.*(?:[0-9]|[\x21-\x2F\x3A-\x40\x5B-\x60\x7B-\x7E])).{8,1024}`;
const PASSWORD_POLICY_MESSAGE = "Le mot de passe doit contenir au moins 8 caractères, une majuscule, une minuscule et un chiffre ou un caractère spécial, et être différent de l'identifiant.";

const PASSWORD_LENGTH = 20;
const PASSWORD_CHARSETS = [
  "ABCDEFGHJKLMNPQRSTUVWXYZ",
  "abcdefghijkmnopqrstuvwxyz",
  "23456789",
  "!@#$%^&*()-_=+[]{}:,.?",
] as const;
const PASSWORD_CHARACTERS = PASSWORD_CHARSETS.join("");

function secureRandomIndex(max: number): number {
  const limit = Math.floor(0x1_0000_0000 / max) * max;
  const buffer = new Uint32Array(1);
  do {
    crypto.getRandomValues(buffer);
  } while (buffer[0] >= limit);
  return buffer[0] % max;
}

function createRandomPassword(username: string): string {
  const characters = PASSWORD_CHARSETS.map(charset => charset[secureRandomIndex(charset.length)]);
  while (characters.length < PASSWORD_LENGTH) {
    characters.push(PASSWORD_CHARACTERS[secureRandomIndex(PASSWORD_CHARACTERS.length)]);
  }
  for (let index = characters.length - 1; index > 0; index--) {
    const swapIndex = secureRandomIndex(index + 1);
    [characters[index], characters[swapIndex]] = [characters[swapIndex], characters[index]];
  }
  const password = characters.join("");
  if (password.toLowerCase() === username.trim().toLowerCase()) return createRandomPassword(username);
  return password;
}

function validatePasswordForUsername(password: string, username: string): string | null {
  if (!new RegExp(`^${PASSWORD_PATTERN}$`).test(password) || password.toLowerCase() === username.trim().toLowerCase()) {
    return PASSWORD_POLICY_MESSAGE;
  }
  return null;
}

const blank: FormData = { username: "", email: "", password: "", role: "chef_service", direction: "", division: "", service: "" };
const roles: Role[] = ["admin", "directeur", "directeur_general_services", "chef_division", "chef_service"];
const field = "w-full h-10 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const dateFormatter = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Africa/Casablanca",
});

function afficherDerniereConnexion(lastLoginAt: string | null): string {
  if (!lastLoginAt) return "Aucune connexion enregistrée";
  const date = new Date(lastLoginAt);
  return Number.isNaN(date.getTime()) ? "Date indisponible" : dateFormatter.format(date);
}

export default function AdminUsers() {
  const { user: current } = useAuth();
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["admin", "users"], queryFn: () => api<AdminUser[]>("/admin/users"), staleTime: 15_000 });
  const reference = useReferenceData();
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [open, setOpen] = useState(false);
  const [passwordFor, setPasswordFor] = useState<AdminUser | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [password, setPassword] = useState("");
  const [showInitialPassword, setShowInitialPassword] = useState(false);
  const [showChangedPassword, setShowChangedPassword] = useState(false);
  const [form, setForm] = useState<FormData>(blank);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const organisation = reference.data?.organisation ?? [];
  const direction = organisation.find(item => item.direction === form.direction);
  const division = direction?.divisions.find(item => item.nom === form.division);
  const directDgs = form.role === "chef_service" && form.direction === DIRECTION_GENERALE_SERVICES;
  const services = directDgs ? reference.data?.servicesDgs : division?.services;
  const visible = query.data?.filter(item => `${item.username} ${item.email ?? ""} ${roleLabels[item.role]} ${item.direction ?? ""} ${item.division ?? ""} ${item.service ?? ""}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
  function begin(user?: AdminUser) {
    setEditing(user ?? null);
    setForm(user ? { username: user.username, email: user.email ?? "", password: "", role: user.role, direction: user.direction ?? (user.role === "chef_service" && !user.division && user.service ? DIRECTION_GENERALE_SERVICES : ""), division: user.division ?? "", service: user.service ?? "" } : blank);
    setShowInitialPassword(false);
    setError(""); setOpen(true);
  }
  function generateInitialPassword() {
    try {
      setForm(previous => ({ ...previous, password: createRandomPassword(previous.username) }));
      setShowInitialPassword(false);
      setError("");
    } catch {
      setError("Le navigateur ne peut pas générer un mot de passe sécurisé.");
    }
  }
  function generateChangedPassword() {
    if (!passwordFor) return;
    try {
      setPassword(createRandomPassword(passwordFor.username));
      setShowChangedPassword(false);
      setError("");
    } catch {
      setError("Le navigateur ne peut pas générer un mot de passe sécurisé.");
    }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!editing) {
      const passwordError = validatePasswordForUsername(form.password, form.username);
      if (passwordError) { setError(passwordError); return; }
    }
    if (reference.isPending || reference.isError) { setError("L’organigramme est indisponible. Réessayez avant d’enregistrer."); return; }
    setBusy(true); setError("");
    const scope = form.role === "admin" || form.role === "directeur_general_services" ? { direction: null, division: null, service: null }
      : form.role === "directeur" ? { direction: form.direction || null, division: null, service: null }
      : form.role === "chef_division" ? { direction: form.direction || null, division: form.division || null, service: null }
       : { direction: directDgs ? null : form.direction || null, division: directDgs ? null : form.division || null, service: form.service || null };
    try {
      if (editing) await api<AdminUser>(`/admin/users/${editing.id}`, { method: "PATCH", body: JSON.stringify({ username: form.username.trim(), email: form.email.trim() || null, role: form.role, ...scope }) });
      else await api<AdminUser>("/admin/users", { method: "POST", body: JSON.stringify({ username: form.username.trim(), email: form.email.trim() || null, password: form.password, role: form.role, ...scope }) });
      setOpen(false); setForm(blank); setShowInitialPassword(false);
      await client.invalidateQueries({ queryKey: ["admin", "users"] });
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  function askToggle(user: AdminUser) {
    if (user.id === current?.id) return;
    setError("");
    setConfirmation({ kind: "toggle", user });
  }
  function askDelete(user: AdminUser) {
    if (user.role === "admin" || user.id === current?.id) return;
    setError("");
    setConfirmation({ kind: "delete", user });
  }
  async function confirmAccountAction() {
    if (!confirmation) return;
    setBusy(true); setError("");
    try {
      if (confirmation.kind === "delete") {
        await api<void>(`/admin/users/${confirmation.user.id}`, { method: "DELETE" });
      } else {
        await api<AdminUser>(`/admin/users/${confirmation.user.id}`, {
          method: "PATCH",
          body: JSON.stringify({ active: !confirmation.user.active }),
        });
      }
      setConfirmation(null);
    } catch (cause) {
      setError(errorMessage(cause));
      return;
    }
    finally { setBusy(false); }
    await client.invalidateQueries({ queryKey: ["admin", "users"] });
  }
  async function changePassword(event: FormEvent) {
    event.preventDefault(); if (!passwordFor) return;
    const passwordError = validatePasswordForUsername(password, passwordFor.username);
    if (passwordError) { setError(passwordError); return; }
    setBusy(true); setError("");
    try { await api<void>(`/admin/users/${passwordFor.id}/password`, { method: "POST", body: JSON.stringify({ password }) }); setPasswordFor(null); setPassword(""); setShowChangedPassword(false); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  return <div className="space-y-6 pb-12">
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4"><div><span className="text-xs font-bold uppercase tracking-widest text-secondary">Administration / accès</span><h1 className="text-3xl font-semibold mt-2">Utilisateurs</h1><p className="text-muted-foreground mt-1">Gérez les comptes et leurs périmètres de travail.</p></div><Button onClick={() => begin()}><Plus className="w-4 h-4 mr-2" /> Nouveau compte</Button></div>
    <div className="relative max-w-sm"><Search className="absolute left-3 top-3 w-4 h-4 text-muted-foreground" /><Input aria-label="Rechercher un utilisateur" placeholder="Rechercher un compte…" className="pl-9 bg-card" value={search} onChange={event => setSearch(event.target.value)} /></div>
    {error && !open && !passwordFor && !confirmation && <p role="alert" className="text-destructive bg-destructive/5 border border-destructive/20 rounded-lg p-3">{error}</p>}
    {query.isPending ? <div className="space-y-3">{[1,2,3,4].map(i => <Skeleton key={i} className="h-20 w-full" />)}</div>
      : query.isError ? <Card><CardContent className="py-10 text-center"><p role="alert">{errorMessage(query.error)}</p><Button variant="outline" className="mt-4" onClick={() => void query.refetch()}>Réessayer</Button></CardContent></Card>
      : visible?.length === 0 ? <Card><CardContent className="py-16 text-center text-muted-foreground"><UserRound className="mx-auto mb-4 w-9 h-9 text-secondary" />{search ? "Aucun compte ne correspond à votre recherche." : "Aucun compte pour le moment."}</CardContent></Card>
      : <div className="border rounded-xl bg-card divide-y overflow-hidden">{visible?.map(user => <div key={user.id} className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center gap-4">
         <div className="flex gap-4 flex-1 min-w-0"><div className="rounded-lg bg-accent text-primary w-11 h-11 shrink-0 grid place-items-center"><Shield className="w-5 h-5" /></div><div className="min-w-0"><div className="font-semibold flex flex-wrap items-center gap-2">{user.username}<span className={`text-xs rounded-full px-2 py-0.5 ${user.active ? "bg-emerald-50 text-emerald-800" : "bg-muted text-muted-foreground"}`}>{user.active ? "Actif" : "Inactif"}</span></div><div className="text-sm text-muted-foreground">{roleLabels[user.role]}{user.division ? ` · ${user.division}` : user.direction ? ` · ${user.direction}` : ""}{user.service ? ` · ${user.service}` : ""}</div><div className="mt-1 text-sm text-muted-foreground">E-mail : {user.email || "non renseigné"}</div><div className="mt-1 text-xs text-muted-foreground">Dernière connexion : {afficherDerniereConnexion(user.lastLoginAt)}</div></div></div>
         <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => begin(user)}><Pencil className="w-3.5 h-3.5 mr-2" /> Modifier</Button><Button size="sm" variant="outline" onClick={() => { setError(""); setPassword(""); setShowChangedPassword(false); setPasswordFor(user); }}><KeyRound className="w-3.5 h-3.5 mr-2" /> Mot de passe</Button><Button size="sm" variant="ghost" disabled={busy || user.id === current?.id} onClick={() => askToggle(user)}>{user.active ? "Désactiver" : "Réactiver"}</Button>{user.role !== "admin" && <Button size="sm" variant="destructive" disabled={busy || user.id === current?.id} onClick={() => askDelete(user)}><Trash2 className="w-3.5 h-3.5 mr-2" /> Supprimer</Button>}</div>
      </div>)}</div>}
     <Dialog open={open} onOpenChange={isOpen => { setOpen(isOpen); if (!isOpen) { setForm(blank); setShowInitialPassword(false); setError(""); } }}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl"><DialogHeader><DialogTitle>{editing ? "Modifier le compte" : "Nouveau compte"}</DialogTitle><DialogDescription>Définissez le rôle et le périmètre de l'utilisateur.</DialogDescription></DialogHeader><form onSubmit={save} className="space-y-4">
       <div className="space-y-1.5"><label htmlFor="account-name" className="text-sm font-medium">Nom d'utilisateur</label><Input id="account-name" autoComplete="off" required value={form.username} onChange={event => setForm({ ...form, username: event.target.value })} /></div>
       <div className="space-y-1.5"><label htmlFor="account-email" className="text-sm font-medium">Adresse e-mail</label><Input id="account-email" type="email" autoComplete="email" maxLength={254} value={form.email} onChange={event => setForm({ ...form, email: event.target.value })} placeholder="nom@organisation.ma" /></div>
        {!editing && <div className="space-y-1.5"><label htmlFor="account-password" className="text-sm font-medium">Mot de passe initial</label><div className="flex gap-2"><Input id="account-password" className="min-w-0" type={showInitialPassword ? "text" : "password"} autoComplete="new-password" minLength={8} maxLength={1024} pattern={PASSWORD_PATTERN} title={PASSWORD_POLICY_MESSAGE} required value={form.password} onChange={event => setForm({ ...form, password: event.target.value })} /><Button type="button" size="sm" variant="outline" data-testid="button-generate-initial-password" onClick={generateInitialPassword}><RefreshCw className="mr-1.5 size-4" aria-hidden="true" />Générer</Button><Button type="button" size="icon" variant="ghost" aria-label={showInitialPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"} data-testid="button-toggle-initial-password-visibility" onClick={() => setShowInitialPassword(value => !value)}>{showInitialPassword ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}</Button></div><p className="text-xs text-muted-foreground">8 caractères minimum, avec une majuscule, une minuscule et un chiffre ou caractère spécial. Différent de l'identifiant.</p></div>}
      <div className="space-y-1.5"><label htmlFor="account-role" className="text-sm font-medium">Rôle</label><select id="account-role" className={field} value={form.role} onChange={event => setForm({ ...form, role: event.target.value as Role, direction: "", division: "", service: "" })}>{roles.map(role => <option key={role} value={role}>{roleLabels[role]}</option>)}</select></div>
       {reference.isPending && <p className="text-sm text-muted-foreground">Chargement de l’organigramme…</p>}
       {reference.isError && <p role="alert" className="text-sm text-destructive">Organigramme indisponible : {errorMessage(reference.error)} <button type="button" className="underline" onClick={() => void reference.refetch()}>Réessayer</button></p>}
         {form.role === "directeur_general_services" && <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground">Accès en lecture à l’ensemble des conventions, y compris celles des services directement rattachés à la DGS.</p>}
         {form.role !== "admin" && form.role !== "directeur_general_services" && <div className="space-y-1.5"><label htmlFor="account-direction" className="text-sm font-medium">Direction ou rattachement</label><select id="account-direction" className={field} disabled={!reference.data} required value={form.direction} onChange={event => setForm({ ...form, direction: event.target.value, division: "", service: "" })}><option value="">Choisir un rattachement</option>{form.role === "chef_service" && <option value={DIRECTION_GENERALE_SERVICES}>DGS — service directement rattaché</option>}{form.direction && !directDgs && !organisation.some(item => item.direction === form.direction) && <option value={form.direction}>{form.direction} (historique)</option>}{organisation.map(item => <option key={item.id} value={item.direction}>{item.direction}</option>)}</select></div>}
        {directDgs && <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground">Ce service relève directement de la Direction Générale des Services, sans direction ni division intermédiaire.</p>}
        {(form.role === "chef_division" || form.role === "chef_service") && !directDgs && <div className="space-y-1.5"><label htmlFor="account-division" className="text-sm font-medium">Division</label><select id="account-division" className={field} disabled={!reference.data} required value={form.division} onChange={event => setForm({ ...form, division: event.target.value, service: "" })}><option value="">Choisir une division</option>{form.division && !direction?.divisions.some(item => item.nom === form.division) && <option value={form.division}>{form.division} (historique)</option>}{direction?.divisions.map(item => <option key={item.id} value={item.nom}>{item.nom}</option>)}</select></div>}
        {form.role === "chef_service" && <div className="space-y-1.5"><label htmlFor="account-service" className="text-sm font-medium">Service</label><select id="account-service" className={field} disabled={!reference.data} required value={form.service} onChange={event => setForm({ ...form, service: event.target.value })}><option value="">Choisir un service</option>{form.service && !services?.some(item => item.nom === form.service) && <option value={form.service}>{form.service} (historique)</option>}{services?.map(item => <option key={item.id} value={item.nom}>{item.nom}</option>)}</select></div>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
       <div className="flex justify-end gap-2 pt-3"><Button type="button" variant="outline" onClick={() => setOpen(false)}>Annuler</Button><Button disabled={busy || !reference.data} type="submit">{busy ? "Enregistrement…" : "Enregistrer"}</Button></div>
    </form></DialogContent></Dialog>
     <Dialog open={!!passwordFor} onOpenChange={isOpen => { if (!isOpen) { setPasswordFor(null); setPassword(""); setShowChangedPassword(false); } }}><DialogContent><DialogHeader><DialogTitle>Changer le mot de passe</DialogTitle><DialogDescription>Nouveau mot de passe pour {passwordFor?.username}.</DialogDescription></DialogHeader><form onSubmit={changePassword} className="space-y-4"><label htmlFor="new-password" className="text-sm font-medium">Nouveau mot de passe</label><div className="flex gap-2"><Input id="new-password" className="min-w-0" type={showChangedPassword ? "text" : "password"} autoComplete="new-password" minLength={8} maxLength={1024} pattern={PASSWORD_PATTERN} title={PASSWORD_POLICY_MESSAGE} required value={password} onChange={event => setPassword(event.target.value)} /><Button type="button" size="sm" variant="outline" data-testid="button-generate-new-password" onClick={generateChangedPassword}><RefreshCw className="mr-1.5 size-4" aria-hidden="true" />Générer</Button><Button type="button" size="icon" variant="ghost" aria-label={showChangedPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"} data-testid="button-toggle-new-password-visibility" onClick={() => setShowChangedPassword(value => !value)}>{showChangedPassword ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}</Button></div><p className="text-xs text-muted-foreground">8 caractères minimum, avec une majuscule, une minuscule et un chiffre ou caractère spécial. Différent de l'identifiant.</p>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}<div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setPasswordFor(null)}>Annuler</Button><Button disabled={busy} type="submit">Mettre à jour</Button></div></form></DialogContent></Dialog>
    <AlertDialog
      open={confirmation !== null}
      onOpenChange={(isOpen) => {
        if (!isOpen && !busy) {
          setConfirmation(null);
          setError("");
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {confirmation?.kind === "delete"
              ? "Supprimer définitivement ce compte ?"
              : confirmation?.user.active
                ? "Désactiver ce compte ?"
                : "Réactiver ce compte ?"}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {confirmation?.kind === "delete"
              ? `Le compte « ${confirmation.user.username} » sera supprimé et ses sessions seront révoquées. Cette action est irréversible.`
              : confirmation?.user.active
                ? `Le compte « ${confirmation.user.username} » ne pourra plus se connecter. Ses sessions en cours seront révoquées.`
                : `Le compte « ${confirmation?.user.username} » pourra de nouveau se connecter.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Annuler</AlertDialogCancel>
          <Button
            type="button"
            variant={confirmation?.kind === "delete" || confirmation?.user.active ? "destructive" : "default"}
            disabled={busy}
            onClick={() => void confirmAccountAction()}
          >
            {busy ? "Traitement…" : confirmation?.kind === "delete" ? "Supprimer le compte" :
              confirmation?.user.active ? "Désactiver" : "Réactiver"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>;
}