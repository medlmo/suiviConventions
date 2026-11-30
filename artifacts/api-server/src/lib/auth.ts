import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { NextFunction, Request, Response } from "express";
import { and, asc, eq, gt, inArray, lte } from "drizzle-orm";
import { db, sessionsTable, usersTable, type AppUser } from "@workspace/db";

const scrypt = promisify(scryptCallback);
export const COOKIE_NAME = "region_session";
const SESSION_HOURS = 24;
const MAX_ACTIVE_SESSIONS_PER_USER = 3;
// These are not credentials: a missing/malformed verifier must always fail,
// but still do the same fixed-size scrypt work as an existing account.
const DUMMY_PASSWORD_SALT = Buffer.alloc(16);
const DUMMY_PASSWORD_KEY = Buffer.alloc(64);
const NEW_PASSWORD_PATTERN = /^(?=.*[A-Z])(?=.*[a-z])(?=.*(?:[0-9]|[\x21-\x2F\x3A-\x40\x5B-\x60\x7B-\x7E])).{8,1024}$/;
export const NEW_PASSWORD_POLICY_MESSAGE =
  "Le mot de passe doit contenir au moins 8 caractères, une majuscule, une minuscule et un chiffre ou un caractère spécial, et être différent de l'identifiant.";

export type Role = "admin" | "directeur" | "directeur_general_services" | "chef_division" | "chef_service";
export type SessionUser = Pick<AppUser, "id" | "username" | "role" | "direction" | "division" | "service" | "active">;

declare global {
  namespace Express {
    interface Request {
      user?: SessionUser;
      sessionId?: number;
    }
  }
}

export function isRole(role: string): role is Role {
  return ["admin", "directeur", "directeur_general_services", "chef_division", "chef_service"].includes(role);
}

export function toSessionUser(user: AppUser): SessionUser {
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    direction: user.direction,
    division: user.division,
    service: user.service,
    active: user.active,
  };
}

async function derivePassword(password: string, salt = randomBytes(16)): Promise<string> {
  const key = (await scrypt(password, salt, 64)) as Buffer;
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}

export async function hashPassword(password: string): Promise<string> {
  return derivePassword(password);
}

export function validateNewPassword(password: string, username: string): string | null {
  if (!NEW_PASSWORD_PATTERN.test(password)) return NEW_PASSWORD_POLICY_MESSAGE;
  if (password.toLowerCase() === username.trim().toLowerCase()) return NEW_PASSWORD_POLICY_MESSAGE;
  return null;
}

export async function verifyPassword(password: string, encoded?: string): Promise<boolean> {
  const verifier = /^scrypt\$([0-9a-fA-F]{32})\$([0-9a-fA-F]{128})$/.exec(encoded ?? "");
  const salt = verifier ? Buffer.from(verifier[1]!, "hex") : DUMMY_PASSWORD_SALT;
  const expected = verifier ? Buffer.from(verifier[2]!, "hex") : DUMMY_PASSWORD_KEY;
  const actual = (await scrypt(password, salt, 64)) as Buffer;
  const matches = timingSafeEqual(actual, expected);
  return verifier !== null && matches;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function bootstrapAdmin(): Promise<void> {
  const existing = await db.select({ value: usersTable.id }).from(usersTable).limit(1);
  if (existing.length > 0) return;
  const password = process.env.ADMIN_BOOTSTRAP_PASSWORD || process.env.INITIAL_ADMIN_PASSWORD;
  if (!password) {
    throw new Error(
      "Aucun compte administrateur n'existe. Configurez le secret ADMIN_BOOTSTRAP_PASSWORD pour créer le compte initial, puis redémarrez le serveur.",
    );
  }
  const passwordError = validateNewPassword(password, "admin");
  if (passwordError) {
    throw new Error(`Le mot de passe initial de l'administrateur est invalide. ${passwordError}`);
  }
  await db.insert(usersTable).values({
    username: "admin",
    passwordHash: await hashPassword(password),
    role: "admin",
    active: true,
  }).onConflictDoNothing();
}

export async function createSession(
  userId: number,
  verifiedPasswordHash: string,
  req: Request,
  res: Response,
): Promise<boolean> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_HOURS * 60 * 60 * 1000);
  const created = await db.transaction(async (tx) => {
    // Serialize logins for this account, including across API instances, so
    // concurrent requests cannot leave more than the session limit active.
    // Also revalidate the exact password verifier checked before this
    // transaction: a reset that won the lock must prevent a stale login.
    const [currentUser] = await tx.select({
      passwordHash: usersTable.passwordHash,
      active: usersTable.active,
    })
      .from(usersTable)
      .where(eq(usersTable.id, userId))
      .for("update");
    if (
      !currentUser ||
      !currentUser.active ||
      currentUser.passwordHash !== verifiedPasswordHash
    ) {
      return false;
    }

    await tx.insert(sessionsTable).values({
      userId,
      tokenHash: hashToken(token),
      expiresAt,
    });

    const activeSessions = await tx.select({ id: sessionsTable.id })
      .from(sessionsTable)
      .where(and(
        eq(sessionsTable.userId, userId),
        gt(sessionsTable.expiresAt, new Date()),
      ))
      .orderBy(asc(sessionsTable.createdAt), asc(sessionsTable.id));
    const oldestSessionsToRevoke = activeSessions
      .slice(0, Math.max(0, activeSessions.length - MAX_ACTIVE_SESSIONS_PER_USER))
      .map(({ id }) => id);
    if (oldestSessionsToRevoke.length > 0) {
      await tx.delete(sessionsTable).where(inArray(sessionsTable.id, oldestSessionsToRevoke));
    }

    await tx.update(usersTable)
      .set({ lastLoginAt: new Date() })
      .where(eq(usersTable.id, userId));
    return true;
  });
  if (!created) return false;

  const secure = req.secure || req.get("x-forwarded-proto")?.split(",")[0]?.trim() === "https";
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "strict",
    secure,
    path: "/api",
    expires: expiresAt,
  });
  return true;
}

export async function cleanExpiredSessions(): Promise<number> {
  const deletedSessions = await db
    .delete(sessionsTable)
    .where(lte(sessionsTable.expiresAt, new Date()))
    .returning({ id: sessionsTable.id });
  return deletedSessions.length;
}

export function clearSessionCookie(req: Request, res: Response): void {
  const secure = req.secure || req.get("x-forwarded-proto")?.split(",")[0]?.trim() === "https";
  res.clearCookie(COOKIE_NAME, { httpOnly: true, sameSite: "strict", secure, path: "/api" });
}

function getSessionCookie(req: Request): string | undefined {
  const cookies = req.headers.cookie?.split(";") ?? [];
  for (const cookie of cookies) {
    const separator = cookie.indexOf("=");
    if (separator < 0 || cookie.slice(0, separator).trim() !== COOKIE_NAME) continue;
    try {
      return decodeURIComponent(cookie.slice(separator + 1).trim());
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export async function sessionMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = getSessionCookie(req);
  if (!token) {
    res.status(401).json({ error: "Authentification requise." });
    return;
  }
  const [session] = await db
    .select({ sessionId: sessionsTable.id, user: usersTable })
    .from(sessionsTable)
    .innerJoin(usersTable, eq(sessionsTable.userId, usersTable.id))
    .where(and(eq(sessionsTable.tokenHash, hashToken(token)), gt(sessionsTable.expiresAt, new Date())))
    .limit(1);
  if (!session || !session.user.active || !isRole(session.user.role)) {
    res.status(401).json({ error: "Session invalide ou expirée." });
    return;
  }
  req.user = toSessionUser(session.user);
  req.sessionId = session.sessionId;
  next();
}

export function authRequired(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: "Authentification requise." });
    return;
  }
  next();
}

export function adminRequired(req: Request, res: Response, next: NextFunction): void {
  if (req.user?.role !== "admin") {
    res.status(req.user ? 403 : 401).json({ error: "Accès réservé à l'administrateur." });
    return;
  }
  next();
}

export function csrfOriginGuard(req: Request, res: Response, next: NextFunction): void {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    next();
    return;
  }
  const origin = req.get("origin");
  // Origin is compared with the Host received for this request. Never let an
  // untrusted X-Forwarded-Host header choose the allowed browser origin.
  const expectedHost = req.get("host");
  if (!origin || !expectedHost) {
    res.status(403).json({ error: "Origine de requête absente ou non autorisée." });
    return;
  }
  try {
    const parsed = new URL(origin);
    const canonicalHost = new URL(`${parsed.protocol}//${expectedHost}`);
    if (
      !["http:", "https:"].includes(parsed.protocol) ||
      parsed.origin !== origin ||
      canonicalHost.username !== "" ||
      canonicalHost.password !== "" ||
      canonicalHost.pathname !== "/" ||
      canonicalHost.search !== "" ||
      canonicalHost.hash !== "" ||
      parsed.host.toLowerCase() !== canonicalHost.host.toLowerCase()
    ) {
      res.status(403).json({ error: "Origine de requête absente ou non autorisée." });
      return;
    }
  } catch {
    res.status(403).json({ error: "Origine de requête absente ou non autorisée." });
    return;
  }
  next();
}