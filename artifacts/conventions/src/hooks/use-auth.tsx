import { createContext, useContext, useEffect, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { DIRECTION_GENERALE_SERVICES } from "@workspace/organisation";

export type Role = "admin" | "directeur" | "directeur_general_services" | "chef_division" | "chef_service";
export type User = { id: number; username: string; role: Role; direction: string | null; division: string | null; service: string | null; active: boolean };
export type AdminUser = User & { email: string | null; lastLoginAt: string | null };
export const roleLabels: Record<Role, string> = {
  admin: "Administrateur", directeur: "Directeur", directeur_general_services: "Directeur Général des Services",
  chef_division: "Chef de division", chef_service: "Chef de service",
};

const TECHNICAL_ERROR_PATTERN = /^(?:HTTP\s+\d{3}\b|Erreur\s+\d{3}\b|Failed to (?:fetch|parse response))/i;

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
    if (typeof status === "number" && Number.isInteger(status) && status >= 400 && status <= 599) {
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
  constructor(public status: number, message: string, public code?: string) { super(message); }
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
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

export function isNetworkError(error: unknown): boolean {
  return extractHttpStatus(error) === undefined;
}

export function errorMessage(error: unknown): string {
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

type AuthContextValue = { user: User | null; setUser: (user: User) => Promise<void>; logout: () => Promise<void> };
const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  useEffect(() => {
    const expire = () => {
      void (async () => {
        await client.cancelQueries();
        client.removeQueries({ predicate: query => query.queryKey[0] !== "auth" });
        client.setQueryData(["auth", "me"], null);
      })();
    };
    window.addEventListener("conventions-session-expired", expire);
    return () => window.removeEventListener("conventions-session-expired", expire);
  }, [client]);
  const query = useQuery({
    queryKey: ["auth", "me"],
    queryFn: async () => {
      try { return await api<User>("/auth/me"); }
      catch (error) { if (error instanceof ApiError && error.status === 401) return null; throw error; }
    },
    retry: false, staleTime: 30_000, refetchOnWindowFocus: true,
  });
  const setUser = async (user: User) => {
    await client.cancelQueries();
    client.removeQueries({ predicate: query => query.queryKey[0] !== "auth" });
    client.setQueryData(["auth", "me"], user);
  };
  const clearSessionState = async () => {
    await client.cancelQueries();
    client.removeQueries({ predicate: query => query.queryKey[0] !== "auth" });
    client.setQueryData(["auth", "me"], null);
  };
  const logout = async () => {
    try {
      await api<void>("/auth/logout", { method: "POST" });
    } catch (error) {
      // If the server already considers the session invalid, clear local state.
      // Otherwise keep the user signed in and let the UI report that logout failed.
      if (error instanceof ApiError && error.status === 401) {
        await clearSessionState();
        return;
      }
      throw error;
    }
    await clearSessionState();
  };
  if (query.isPending) return <div className="min-h-[100dvh] bg-background p-8" aria-label="Chargement de la session"><div className="mx-auto max-w-5xl animate-pulse space-y-6"><div className="h-14 w-64 rounded bg-muted" /><div className="h-40 rounded bg-muted" /><div className="h-64 rounded bg-muted" /></div></div>;
  if (query.isError) return <div className="min-h-[100dvh] bg-background grid place-items-center p-6"><div className="bg-card border rounded-xl p-8 max-w-md space-y-4"><h1 className="text-xl font-bold">Connexion au serveur impossible</h1><p className="text-muted-foreground">{errorMessage(query.error)}</p><button className="text-primary underline" onClick={() => void query.refetch()}>Réessayer</button></div></div>;
  return <AuthContext.Provider value={{ user: query.data ?? null, setUser, logout }}>{children}</AuthContext.Provider>;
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