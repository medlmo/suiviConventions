import { Router, type IRouter } from "express";
import { asc, count, eq, sql } from "drizzle-orm";
import { db, sessionsTable, usersTable } from "@workspace/db";
import {
  adminRequired,
  hashPassword,
  validateNewPassword,
  type Role,
  toSessionUser,
} from "../../lib/auth";
import {
  initializeReferenceData,
  loadReferenceDataFrom,
  isKnownDirectorate,
  divisionBelongsToDirectorate,
  serviceBelongsToDivision,
  getServiceScope,
  type ReferenceData,
} from "../../lib/reference-data";
import { postgresErrorCode } from "../../lib/database-errors";

const router: IRouter = Router();
const ROLES = ["admin", "directeur", "directeur_general_services", "chef_division", "chef_service"] as const;
type Profile = Pick<typeof usersTable.$inferInsert, "role" | "direction" | "division" | "service">;

function profileIsValid(profile: Profile, reference: ReferenceData): boolean {
  const { role, direction, division, service } = profile;
  if (!ROLES.includes(role as Role)) return false;
  if (direction !== null && direction !== undefined && !isKnownDirectorate(reference, direction)) return false;
  if (division !== null && division !== undefined && (!direction || !divisionBelongsToDirectorate(reference, direction, division))) return false;
  if (role === "chef_service") return getServiceScope(reference, profile) !== null;
  if (service !== null && service !== undefined && (!division || !serviceBelongsToDivision(reference, division, service))) return false;
  if (role === "admin") return true;
  if (role === "directeur") return !!direction && isKnownDirectorate(reference, direction) && !division && !service;
  if (role === "directeur_general_services") return !direction && !division && !service;
  if (role === "chef_division") return !!direction && !!division && divisionBelongsToDirectorate(reference, direction, division) && !service;
  return !!direction && !!division && !!service && serviceBelongsToDivision(reference, division, service);
}

function idFrom(raw: string | string[] | undefined): number | undefined {
  const number = Number(Array.isArray(raw) ? raw[0] : raw);
  return Number.isSafeInteger(number) && number > 0 ? number : undefined;
}

function publicUser(user: typeof usersTable.$inferSelect) {
  return {
    ...toSessionUser(user),
    email: user.email,
    createdAt: user.createdAt.toISOString(),
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
  };
}

function parseEmail(value: unknown): { valid: true; email: string | null } | { valid: false } {
  if (value === undefined || value === null) return { valid: true, email: null };
  if (typeof value !== "string") return { valid: false };
  const email = value.trim();
  if (!email) return { valid: true, email: null };
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { valid: false };
  return { valid: true, email };
}

router.get("/admin/users", adminRequired, async (_req, res): Promise<void> => {
  const users = await db.select().from(usersTable).orderBy(
    sql`CASE ${usersTable.role}
      WHEN 'admin' THEN 0
      WHEN 'directeur_general_services' THEN 1
      WHEN 'directeur' THEN 2
      WHEN 'chef_division' THEN 3
      WHEN 'chef_service' THEN 4
      ELSE 5
    END`,
    asc(usersTable.username),
  );
  res.json(users.map(publicUser));
});

router.post("/admin/users", adminRequired, async (req, res): Promise<void> => {
  const body = req.body as Record<string, unknown> | null;
  if (!body || typeof body.username !== "string" || typeof body.password !== "string" || typeof body.role !== "string") {
    res.status(400).json({ error: "Identifiant, mot de passe et rôle sont requis." });
    return;
  }
  const username = body.username.trim();
  const role = body.role as Role;
  const parsedEmail = parseEmail(body.email);
  if (!username || username.length > 100) {
    res.status(400).json({ error: "Identifiant invalide." });
    return;
  }
  if (!parsedEmail.valid) {
    res.status(400).json({ error: "Adresse e-mail invalide." });
    return;
  }
  const passwordError = validateNewPassword(body.password, username);
  if (passwordError) {
    res.status(400).json({ error: passwordError });
    return;
  }
  if (
    ["direction", "division", "service"].some(
      (field) => body[field] !== undefined && body[field] !== null && typeof body[field] !== "string",
    ) ||
    (body.active !== undefined && typeof body.active !== "boolean")
  ) {
    res.status(400).json({ error: "Les champs de périmètre ou d'activation sont invalides." });
    return;
  }
  const profile = {
    role,
    direction: typeof body.direction === "string" ? body.direction : null,
    division: typeof body.division === "string" ? body.division : null,
    service: typeof body.service === "string" ? body.service : null,
  };
  await initializeReferenceData();
  try {
    const passwordHash = await hashPassword(body.password);
    const outcome = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(741024, 1)`);
      const reference = await loadReferenceDataFrom(tx);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(741023, 1)`);
      if (!profileIsValid(profile, reference)) return { kind: "invalid-profile" as const };
      const [user] = await tx.insert(usersTable).values({
        username,
        email: parsedEmail.email,
        passwordHash,
        ...profile,
        active: typeof body.active === "boolean" ? body.active : true,
      }).returning();
      return user ? { kind: "created" as const, user } : { kind: "missing" as const };
    });
    if (outcome.kind === "invalid-profile") {
      res.status(400).json({ error: "Le rôle et le périmètre ne correspondent pas à l'organigramme officiel." });
      return;
    }
    if (outcome.kind !== "created") {
      res.status(400).json({ error: "Le compte n'a pas pu être créé." });
      return;
    }
    res.status(201).json(publicUser(outcome.user));
  } catch (error) {
    if (postgresErrorCode(error) === "23505") {
      res.status(409).json({ error: "Cet identifiant existe déjà." });
      return;
    }
    throw error;
  }
});

router.patch("/admin/users/:id", adminRequired, async (req, res): Promise<void> => {
  const id = idFrom(req.params.id);
  const body = req.body as Record<string, unknown> | null;
  if (!id || !body || Array.isArray(body)) {
    res.status(400).json({ error: "Paramètres ou corps invalides." });
    return;
  }
  const allowed = new Set(["username", "email", "role", "direction", "division", "service", "active"]);
  if (Object.keys(body).some((key) => !allowed.has(key))) {
    res.status(400).json({ error: "Champ non autorisé." });
    return;
  }
  if (body.username !== undefined) {
    if (typeof body.username !== "string" || !body.username.trim() || body.username.trim().length > 100) {
      res.status(400).json({ error: "Identifiant invalide." });
      return;
    }
  }
  const parsedEmail = body.email === undefined ? undefined : parseEmail(body.email);
  if (parsedEmail && !parsedEmail.valid) {
    res.status(400).json({ error: "Adresse e-mail invalide." });
    return;
  }
  if (body.active !== undefined) {
    if (typeof body.active !== "boolean") {
      res.status(400).json({ error: "Le statut actif doit être booléen." });
      return;
    }
  }
  if (body.role !== undefined && typeof body.role !== "string") {
    res.status(400).json({ error: "Rôle invalide." });
    return;
  }
  if (
    ["direction", "division", "service"].some(
      (field) => body[field] !== undefined && body[field] !== null && typeof body[field] !== "string",
    )
  ) {
    res.status(400).json({ error: "Périmètre invalide." });
    return;
  }
  try {
    await initializeReferenceData();
    const outcome = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(741024, 1)`);
      const reference = await loadReferenceDataFrom(tx);
      // Serialize account changes so parallel admin requests cannot each
      // believe they are leaving another active administrator behind.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(741023, 1)`);
      const [current] = await tx.select().from(usersTable)
        .where(eq(usersTable.id, id))
        .for("update");
      if (!current) return { kind: "missing" as const };

      const profile: Profile = {
        role: (body.role ?? current.role) as Role,
        direction: (body.direction === undefined ? current.direction : body.direction) as string | null,
        division: (body.division === undefined ? current.division : body.division) as string | null,
        service: (body.service === undefined ? current.service : body.service) as string | null,
      };
      if (!profileIsValid(profile, reference)) return { kind: "invalid-profile" as const };

      const nextActive = body.active === undefined ? current.active : body.active as boolean;
      const willRemainActiveAdmin = profile.role === "admin" && nextActive;
      if (current.role === "admin" && current.active && !willRemainActiveAdmin) {
        const [activeAdmins] = await tx.select({ total: count() }).from(usersTable)
          .where(sql`${usersTable.role} = 'admin' AND ${usersTable.active} = TRUE`);
        if ((activeAdmins?.total ?? 0) <= 1) return { kind: "last-admin" as const };
      }

      const patch: Partial<typeof usersTable.$inferInsert> = { ...profile, updatedAt: new Date() };
      if (typeof body.username === "string") patch.username = body.username.trim();
      if (parsedEmail?.valid) patch.email = parsedEmail.email;
      if (typeof body.active === "boolean") patch.active = body.active;
      const [updated] = await tx.update(usersTable).set(patch)
        .where(eq(usersTable.id, id))
        .returning();
      if (!updated) return { kind: "missing" as const };
      if (
        body.active === false || body.role !== undefined ||
        body.direction !== undefined || body.division !== undefined || body.service !== undefined
      ) {
        await tx.delete(sessionsTable).where(eq(sessionsTable.userId, id));
      }
      return { kind: "updated" as const, user: updated };
    });
    if (outcome.kind === "missing") {
      res.status(404).json({ error: "Compte introuvable." });
      return;
    }
    if (outcome.kind === "invalid-profile") {
      res.status(400).json({ error: "Le rôle et le périmètre ne correspondent pas à l'organigramme officiel." });
      return;
    }
    if (outcome.kind === "last-admin") {
      res.status(409).json({ error: "Impossible de désactiver ou rétrograder le dernier administrateur actif." });
      return;
    }
    res.json(publicUser(outcome.user));
  } catch (error) {
    if (postgresErrorCode(error) === "23505") {
      res.status(409).json({ error: "Cet identifiant existe déjà." });
      return;
    }
    throw error;
  }
});

router.delete("/admin/users/:id", adminRequired, async (req, res): Promise<void> => {
  const id = idFrom(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Identifiant de compte invalide." });
    return;
  }

  const outcome = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(741023, 1)`);
    const [user] = await tx.select().from(usersTable)
      .where(eq(usersTable.id, id))
      .for("update");
    if (!user) return "missing" as const;
    if (user.role === "admin") return "admin" as const;

    await tx.delete(sessionsTable).where(eq(sessionsTable.userId, id));
    const [deleted] = await tx.delete(usersTable)
      .where(eq(usersTable.id, id))
      .returning({ id: usersTable.id });
    return deleted ? "deleted" as const : "missing" as const;
  });

  if (outcome === "missing") {
    res.status(404).json({ error: "Compte introuvable." });
    return;
  }
  if (outcome === "admin") {
    res.status(403).json({ error: "Un compte administrateur ne peut pas être supprimé." });
    return;
  }
  res.sendStatus(204);
});

router.post("/admin/users/:id/password", adminRequired, async (req, res): Promise<void> => {
  const id = idFrom(req.params.id);
  const password = (req.body as { password?: unknown } | null)?.password;
  if (!id || typeof password !== "string") {
    res.status(400).json({ error: "Identifiant ou mot de passe invalide." });
    return;
  }
  const [target] = await db.select({ username: usersTable.username }).from(usersTable).where(eq(usersTable.id, id)).limit(1);
  if (!target) {
    res.status(404).json({ error: "Compte introuvable." });
    return;
  }
  const passwordError = validateNewPassword(password, target.username);
  if (passwordError) {
    res.status(400).json({ error: passwordError });
    return;
  }
  const passwordHash = await hashPassword(password);
  const outcome = await db.transaction(async (tx) => {
    const [current] = await tx.select({ username: usersTable.username }).from(usersTable)
      .where(eq(usersTable.id, id))
      .for("update");
    if (!current) return { kind: "missing" as const };

    // The username may have changed while the password hash was being derived.
    const currentPasswordError = validateNewPassword(password, current.username);
    if (currentPasswordError) {
      return { kind: "invalid-password" as const, error: currentPasswordError };
    }

    const [updated] = await tx.update(usersTable).set({
      passwordHash,
      updatedAt: new Date(),
    }).where(eq(usersTable.id, id)).returning({ id: usersTable.id });
    if (!updated) return { kind: "missing" as const };

    // Keep the password change and revocation in one commit. If deletion fails,
    // the transaction rolls back the new password hash as well.
    await tx.delete(sessionsTable).where(eq(sessionsTable.userId, id));
    return { kind: "updated" as const };
  });

  if (outcome.kind === "missing") {
    res.status(404).json({ error: "Compte introuvable." });
    return;
  }
  if (outcome.kind === "invalid-password") {
    res.status(400).json({ error: outcome.error });
    return;
  }
  res.sendStatus(204);
});

export default router;
