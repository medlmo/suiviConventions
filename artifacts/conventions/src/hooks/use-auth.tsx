import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { DIRECTION_GENERALE_SERVICES } from "@workspace/organisation";
import { useLocation } from "wouter";
import { clearToasts } from "@/hooks/use-toast";

export type Role = "admin" | "directeur" | "directeur_general_services" | "chef_division" | "chef_service";
export type User = { id: number; username: string; role: Role; direction: string | null; division: string | null; service: string | null; active: boolean };
export type AdminUser = User & { email: string | null; lastLoginAt: string | null };
export const roleLabels: Record<Role, string> = {
  admin: "Administrateur", directeur: "Directeur", directeur_general_services: "Directeur Général des Services",
  chef_division: "Chef de division", chef_service: "Chef de service",
};

const TECHNICAL_ERROR_PATTERN = /^(?:HTTP\s+\d{3}\b|Erreur\s+\d{3}\b|Failed to (?:fetch|parse response))/i;
const UNREADABLE_RESPONSE_CODE = "INVALID_RESPONSE";
const UNREADABLE_RESPONSE_MESSAGE = "Le serveur a répondu, mais les données reçues sont illisibles. Veuillez réessayer. Si le problème persiste, contactez l’administrateur.";

function defaultStatusMessage(status: number): string {
  if (status === 401) return "Votre session a expiré. Veuillez vous reconnecter.";
  if (status === 403) return "Vous n’avez pas accès à cette opération.";
  if (status === 404) return "La ressource demandée est introuvable.";
  if (status === 409) return "Cette donnée a changé depuis son ouverture. Actualisez avant de réessayer.";
  if (status === 413) return "Le fichier ou les données envoyés dépassent la taille maximale autorisée.";
  if (status === 423) return "Ce document est temporairement indisponible pendant son contrôle.";
  if (status === 429) return "Trop de tentatives en peu de temps. Patientez quelques instants avant de réessayer.";
  if (status >= 500) return "Le serveur rencontre une erreur temporaire. Veuillez réessayer dans quelques instants.";
  return "La demande n’a pas pu être traitée. Vérifiez les informations saisies, puis réessayez.";
}

function extractHttpStatus(error: unknown): number | undefined {
  if (error && typeof error === "object" && "status" in error) {
    const status = (error as { status?: unknown }).status;
    if (typeof status === "number" && Number.isInteger(status) && status >= 100 && status <= 599) {
      return status;
    }
  }
  return undefined;
}

function extractServerMessage(error: unknown): string | null {
  if (error instanceof ApiError) {
    const trimmed = error.message.trim();
    return trimmed && !TECHNICAL_ERROR_PATTERN.test(trimmed) ? trimmed : null;
  }
  if (error && typeof error === "object" && "data" in error) {
    const data = (error as { data?: unknown }).data;
    if (data && typeof data === "object") {
      const candidate = (data as { error?: unknown; message?: unknown }).error
        ?? (data as { message?: unknown }).message;
      if (typeof candidate === "string") {
        const trimmed = candidate.trim();
        return trimmed && !TECHNICAL_ERROR_PATTERN.test(trimmed) ? trimmed : null;
      }
    }
  }
  return null;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public cause?: unknown,
  ) { super(message); }
}

function isUnreadableResponseError(error: unknown): boolean {
  if (error instanceof ApiError && error.code === UNREADABLE_RESPONSE_CODE) return true;
  return error instanceof Error && error.name === "ResponseParseError";
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...init, credentials: "include",
    headers: { ...(init?.body ? { "Content-Type": "application/json" } : {}), ...init?.headers },
  });
  if (!response.ok) {
    if (response.status === 401 && path !== "/auth/login" && path !== "/auth/me") window.dispatchEvent(new Event("conventions-session-expired"));
    let message = "";
    let code: string | undefined;
    try {
      const body = await response.json();
      message = body.message || body.error || "";
      code = typeof body.code === "string" ? body.code : undefined;
    } catch { /* The response may not contain JSON. */ }
    throw new ApiError(response.status, message || defaultStatusMessage(response.status), code);
  }
  if (response.status === 204) return undefined as T;

  // Keep response-stream failures as transport errors, but distinguish a
  // successfully received body that cannot be decoded as JSON.
  const rawBody = await response.text();
  try {
    return JSON.parse(rawBody) as T;
  } catch (cause) {
    throw new ApiError(
      response.status,
      UNREADABLE_RESPONSE_MESSAGE,
      UNREADABLE_RESPONSE_CODE,
      cause,
    );
  }
}

export function isNetworkError(error: unknown): boolean {
  return !isUnreadableResponseError(error) && extractHttpStatus(error) === undefined;
}

export function errorMessage(error: unknown): string {
  if (isUnreadableResponseError(error)) return UNREADABLE_RESPONSE_MESSAGE;
  const status = extractHttpStatus(error);
  if (status !== undefined) {
    if (status === 401) return defaultStatusMessage(401);
    if (status === 403) return defaultStatusMessage(403);
    if (status >= 500) {
      return status === 503
        ? (extractServerMessage(error) ?? defaultStatusMessage(503))
        : defaultStatusMessage(status);
    }
    return extractServerMessage(error) ?? defaultStatusMessage(status);
  }
  return "Impossible de joindre le serveur. Vérifiez votre connexion, puis réessayez.";
}

/** Page affichée juste après la connexion. */
export function homePathForRole(role: Role): string {
  return role === "directeur" || role === "directeur_general_services" ? "/overview" : "/";
}

type AuthContextValue = { user: User | null; setUser: (user: User) => Promise<void>; logout: () => Promise<void> };
const AuthContext = createContext<AuthContextValue | null>(null);
const LOGOUT_PENDING_KEY = "conventions.logout.pending";
const LOGIN_CHANGED_KEY = "conventions.login.changed";
const SESSION_QUERY_KEY = ["auth", "me"] as const;

function sessionScope(user?: User | null): string {
  return user
    ? JSON.stringify([user.id, user.role, user.direction, user.division, user.service, user.active])
    : "anonymous";
}

type LogoutState = "idle" | "pending" | "locked";

function hasPendingLogout(): boolean {
  try {
    return window.localStorage.getItem(LOGOUT_PENDING_KEY) === "true";
  } catch {
    return false;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const [, navigate] = useLocation();
  const [logoutState, setLogoutState] = useState<LogoutState>(() => hasPendingLogout() ? "locked" : "idle");
  const logoutInProgress = useRef(false);
  const [checkingLogin, setCheckingLogin] = useState(false);
  const loginChange = useRef(0);
  const purgePrivateState = () => {
    clearToasts();
    client.removeQueries({ predicate: query => query.queryKey[0] !== "auth" });
    client.getMutationCache().clear();
  };
  const replaceSession = async (user: User | null) => {
    await client.cancelQueries({ queryKey: SESSION_QUERY_KEY, exact: true });
    purgePrivateState();
    client.setQueryData(SESSION_QUERY_KEY, user);
  };

  useEffect(() => {
    const expire = () => { void replaceSession(null); };
    window.addEventListener("conventions-session-expired", expire);
    return () => window.removeEventListener("conventions-session-expired", expire);
  }, [client]);
  useEffect(() => {
    const syncLogout = (event: StorageEvent) => {
      if (event.key === LOGIN_CHANGED_KEY && !hasPendingLogout() && !logoutInProgress.current) {
        const change = ++loginChange.current;
        // Masquer l’ancien profil avant la prochaine image, sans identité dans le signal.
        flushSync(() => setCheckingLogin(true));
        purgePrivateState();
        void client.resetQueries({ queryKey: SESSION_QUERY_KEY, exact: true }).finally(() => {
          if (change === loginChange.current) setCheckingLogin(false);
        });
        return;
      }
      if (event.key !== LOGOUT_PENDING_KEY && event.key !== null) return;
      if (event.key === null) {
        setLogoutState("locked");
        void replaceSession(null);
        return;
      }
      if (hasPendingLogout()) {
        setLogoutState("locked");
        void replaceSession(null);
      } else if (!logoutInProgress.current) {
        void (async () => {
          await replaceSession(null);
          setLogoutState("idle");
          navigate("/sign-in");
        })();
      }
    };
    window.addEventListener("storage", syncLogout);
    return () => window.removeEventListener("storage", syncLogout);
  }, [client, navigate]);

  const query = useQuery({
    queryKey: SESSION_QUERY_KEY,
    queryFn: async ({ signal }) => {
      let nextUser: User | null;
      try { nextUser = await api<User>("/auth/me", { signal }); }
      catch (error) {
        if (!(error instanceof ApiError && error.status === 401)) throw error;
        nextUser = null;
      }
      signal.throwIfAborted();
      const previousUser = client.getQueryData<User | null>(SESSION_QUERY_KEY);
      if (!nextUser || sessionScope(previousUser) !== sessionScope(nextUser)) purgePrivateState();
      return nextUser;
    },
    retry: false, staleTime: 30_000, refetchOnWindowFocus: "always",
    enabled: logoutState === "idle",
  });
  const setUser = async (user: User) => {
    await replaceSession(user);
    try {
      window.localStorage.setItem(LOGIN_CHANGED_KEY, crypto.randomUUID());
    } catch {
      // Le retour au premier plan revalide aussi la session sans stockage local.
    }
  };
  const logout = async () => {
    if (logoutInProgress.current) return;
    logoutInProgress.current = true;
    setLogoutState("pending");
    try {
      try {
        window.localStorage.setItem(LOGOUT_PENDING_KEY, "true");
      } catch {
        // The current tab remains locked even when cross-tab storage is unavailable.
      }
      await replaceSession(null);
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
        signal: AbortSignal.timeout(10_000),
      });
      if (response.status !== 204 && response.status !== 401) {
        throw new Error("Logout was not confirmed");
      }
      try {
        window.localStorage.removeItem(LOGOUT_PENDING_KEY);
      } catch {
        // Keep this tab signed out even if the browser blocks storage cleanup.
      }
      setLogoutState("idle");
      navigate("/sign-in");
    } catch {
      setLogoutState("locked");
    } finally {
      logoutInProgress.current = false;
    }
  };
  if (logoutState !== "idle") {
    return (
      <div className="min-h-[100dvh] bg-background grid place-items-center p-6">
        <div className="bg-card border rounded-xl p-8 max-w-md space-y-4">
          <h1 className="text-xl font-bold">
            {logoutState === "pending" ? "Déconnexion en cours" : "Déconnexion non confirmée"}
          </h1>
          <p className="text-muted-foreground">
            {logoutState === "pending"
              ? "Vos données ont été masquées. Veuillez patienter pendant la confirmation du serveur."
              : "La session peut encore être active. Réessayez pour confirmer la déconnexion avant de fermer cette page."}
          </p>
          {logoutState === "locked" && (
            <button className="text-primary underline" onClick={() => void logout()}>
              Réessayer la déconnexion
            </button>
          )}
        </div>
      </div>
    );
  }
  if (checkingLogin || query.isPending) return <div className="min-h-[100dvh] bg-background p-8" aria-label="Chargement de la session"><div className="mx-auto max-w-5xl animate-pulse space-y-6"><div className="h-14 w-64 rounded bg-muted" /><div className="h-40 rounded bg-muted" /><div className="h-64 rounded bg-muted" /></div></div>;
  if (query.isError) return <div className="min-h-[100dvh] bg-background grid place-items-center p-6"><div className="bg-card border rounded-xl p-8 max-w-md space-y-4"><h1 className="text-xl font-bold">Connexion au serveur impossible</h1><p className="text-muted-foreground">{errorMessage(query.error)}</p><button className="text-primary underline" onClick={() => void query.refetch()}>Réessayer</button></div></div>;
  return <AuthContext.Provider key={sessionScope(query.data)} value={{ user: query.data ?? null, setUser, logout }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("AuthProvider manquant");
  return value;
}

export function canEditConvention(user: User, convention?: { rattachement?: string | null; responsableProjet?: string | null }): boolean {
  if (user.role === "admin") return true;
  if (user.role === "directeur" || user.role === "directeur_general_services") return false;
  if (!convention) return true;
  if (user.role === "chef_division") return !!user.division && convention.rattachement === user.division;
  return !!user.service && !!rattachementUtilisateur(user) &&
    convention.rattachement === rattachementUtilisateur(user) && convention.responsableProjet === user.service;
}

export function rattachementUtilisateur(user: User): string | null {
  if (user.division) return user.division;
  return user.role === "chef_service" && !user.direction && user.service ? DIRECTION_GENERALE_SERVICES : null;
}