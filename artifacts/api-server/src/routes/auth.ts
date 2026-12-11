import { Router, type IRouter } from "express";
import { and, eq, ne, sql } from "drizzle-orm";
import { db, sessionsTable, usersTable } from "@workspace/db";
import { ChangeOwnPasswordBody, LoginBody } from "@workspace/api-zod";
import {
  createSession,
  hashPassword,
  isRole,
  sessionMiddleware,
  clearSessionCookie,
  validateNewPassword,
  verifyPassword,
  toSessionUser,
} from "../lib/auth";
import {
  reserveLoginAttempt, reserveLoginVerification, resetLoginAttempts,
} from "../lib/login-rate-limit";

const router: IRouter = Router();

router.post("/auth/login", async (req, res): Promise<void> => {
  const parsed = LoginBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Identifiant et mot de passe requis." });
    return;
  }
  const username = parsed.data.username.trim();
  const ip = req.ip || "unknown";
  const retryAfter = reserveLoginAttempt(username, ip);
  if (retryAfter > 0) {
    res.setHeader("Retry-After", String(retryAfter));
    res.status(429).json({ error: "Trop de tentatives depuis cette adresse. Réessayez ultérieurement." });
    return;
  }
  const releaseVerification = reserveLoginVerification();
  if (!releaseVerification) {
    res.setHeader("Retry-After", "1");
    res.status(429).json({ error: "Le service de connexion est occupé. Réessayez dans quelques instants." });
    return;
  }
  try {
    const [user] = await db.select().from(usersTable)
      .where(sql`lower(${usersTable.username}) = lower(${username})`)
      .limit(1);
    const passwordValid = await verifyPassword(parsed.data.password, user?.passwordHash);
    if (!user || !user.active || !passwordValid || !isRole(user.role)) {
      res.status(401).json({ error: "Identifiant ou mot de passe invalide." });
      return;
    }
    const sessionCreated = await createSession(user.id, user.passwordHash, req, res);
    if (!sessionCreated) {
      res.status(401).json({ error: "Identifiant ou mot de passe invalide." });
      return;
    }
    resetLoginAttempts(username, ip);
    res.json(toSessionUser(user));
  } finally {
    releaseVerification();
  }
});

router.get("/auth/me", sessionMiddleware, (req, res): void => {
  res.json(req.user);
});

router.post("/auth/logout", sessionMiddleware, async (req, res): Promise<void> => {
  if (req.sessionId !== undefined) {
    await db.delete(sessionsTable).where(eq(sessionsTable.id, req.sessionId));
  }
  clearSessionCookie(req, res);
  res.sendStatus(204);
});

router.post("/auth/password", sessionMiddleware, async (req, res): Promise<void> => {
  if (req.user?.role === "admin") {
    res.status(403).json({ error: "Les administrateurs gèrent les mots de passe depuis la gestion des utilisateurs." });
    return;
  }

  const parsed = ChangeOwnPasswordBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Les mots de passe fournis sont invalides." });
    return;
  }

  const userId = req.user?.id;
  const sessionId = req.sessionId;
  if (userId === undefined || sessionId === undefined) {
    res.status(401).json({ error: "Authentification requise." });
    return;
  }

  const releaseVerification = reserveLoginVerification();
  if (!releaseVerification) {
    res.setHeader("Retry-After", "1");
    res.status(429).json({ error: "Le service d’authentification est occupé. Réessayez dans quelques instants." });
    return;
  }

  try {
    const [account] = await db.select({
      username: usersTable.username,
      passwordHash: usersTable.passwordHash,
      active: usersTable.active,
    }).from(usersTable).where(eq(usersTable.id, userId)).limit(1);

    if (!account?.active) {
      res.status(401).json({ error: "Session invalide ou expirée." });
      return;
    }
    if (!await verifyPassword(parsed.data.currentPassword, account.passwordHash)) {
      res.status(400).json({ error: "Le mot de passe actuel est incorrect." });
      return;
    }
    if (parsed.data.currentPassword === parsed.data.newPassword) {
      res.status(400).json({ error: "Le nouveau mot de passe doit être différent de l’actuel." });
      return;
    }

    const passwordError = validateNewPassword(parsed.data.newPassword, account.username);
    if (passwordError) {
      res.status(400).json({ error: passwordError });
      return;
    }

    const passwordHash = await hashPassword(parsed.data.newPassword);
    const outcome = await db.transaction(async (tx) => {
      const [current] = await tx.select({
        username: usersTable.username,
        passwordHash: usersTable.passwordHash,
        active: usersTable.active,
      }).from(usersTable).where(eq(usersTable.id, userId)).for("update");

      if (!current?.active) return { kind: "missing" as const };
      if (current.passwordHash !== account.passwordHash) return { kind: "changed" as const };

      const currentPasswordError = validateNewPassword(parsed.data.newPassword, current.username);
      if (currentPasswordError) {
        return { kind: "invalid-password" as const, error: currentPasswordError };
      }

      await tx.update(usersTable).set({
        passwordHash,
        updatedAt: new Date(),
      }).where(eq(usersTable.id, userId));
      await tx.delete(sessionsTable).where(and(
        eq(sessionsTable.userId, userId),
        ne(sessionsTable.id, sessionId),
      ));
      return { kind: "updated" as const };
    });

    if (outcome.kind === "missing") {
      res.status(401).json({ error: "Session invalide ou expirée." });
      return;
    }
    if (outcome.kind === "changed") {
      res.status(409).json({ error: "Le mot de passe a changé entre-temps. Réessayez avec le mot de passe actuel." });
      return;
    }
    if (outcome.kind === "invalid-password") {
      res.status(400).json({ error: outcome.error });
      return;
    }
    res.sendStatus(204);
  } finally {
    releaseVerification();
  }
});

export default router;