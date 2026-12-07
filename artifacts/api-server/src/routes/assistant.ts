import { Router, type IRouter } from "express";
import { AskConventionsAssistantResponse } from "@workspace/api-zod";
import { isRole } from "../lib/auth";
import { META_ALERTES } from "../lib/alertes";
import {
  AssistantProviderUnavailableError,
  assistantQuestion,
  interpretAssistantQuestion,
  normalizeAssistantText,
} from "../lib/assistant-plan";
import { communeByCode, provinceByCode, territoryKey } from "../lib/overview-geography";
import { queryAssistantSummary, queryOverviewOptions, validTerritoryFilters } from "../lib/overview-queries";
import { loadReferenceData } from "../lib/reference-data";
import { assertValidApiResponse } from "./conventions/commun";

const router: IRouter = Router();
const limits = new Map<number, { until: number; count: number }>();
const countFormat = new Intl.NumberFormat("fr-MA");
const amountFormat = new Intl.NumberFormat("fr-MA", { style: "currency", currency: "MAD" });
const stageTitles = {
  visees: "Visées",
  enCoursDeVisa: "En cours de visa",
  enCoursDeSignature: "En cours de signature",
  autres: "Approuvées par le conseil",
};
const clarification = "Précisez l’indicateur, la période ou le regroupement souhaité. Par exemple « Quel est le budget alloué par province en 2026 ? ».";

function matchingTerritory<T extends { code: string; name: string }>(options: Iterable<T>, input: string | null) {
  if (!input) return undefined;
  const matches = [...options].filter(option => option.code === input || territoryKey(option.name) === territoryKey(input));
  return matches.length === 1 ? matches[0] : undefined;
}

router.post("/assistant/conventions", async (req, res): Promise<void> => {
  const user = req.user;
  if (!user?.active) {
    res.status(401).json({ error: "Une session active est requise." });
    return;
  }
  if (!isRole(user.role)) {
    res.status(403).json({ error: "Accès réservé aux utilisateurs habilités." });
    return;
  }

  const input = assistantQuestion.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: "Formulez une question de 3 à 450 caractères." });
    return;
  }

  // Reserve synchronously before awaiting the model or database.
  const now = Date.now();
  for (const [id, limit] of limits) if (limit.until <= now) limits.delete(id);
  const limit = limits.get(user.id) ?? { until: now + 60_000, count: 0 };
  if (limit.count >= 10 || (!limits.has(user.id) && limits.size >= 1000)) {
    res.setHeader("Retry-After", String(Math.max(1, Math.ceil((limit.until - now) / 1000))));
    res.status(429).json({ error: "Trop de questions. Réessayez dans un instant." });
    return;
  }
  limit.count++;
  limits.set(user.id, limit);

  try {
    const plan = await interpretAssistantQuestion(input.data.question);
    if (!plan.supported || (plan.fromYear && plan.toYear && plan.fromYear > plan.toYear)) {
      res.json({ message: clarification, groups: [] });
      return;
    }

    const province = matchingTerritory(provinceByCode.values(), plan.province);
    const commune = matchingTerritory(communeByCode.values(), plan.commune);
    if ((plan.province && !province) || (plan.commune && !commune)
        || !validTerritoryFilters({ province: province?.code, commune: commune?.code })) {
      res.json({ message: "Le territoire demandé est introuvable, ambigu ou incompatible. Précisez la province ou la commune.", groups: [] });
      return;
    }

    const reference = await loadReferenceData();
    const filters: Parameters<typeof queryAssistantSummary>[2] = {
      province: province?.code,
      commune: commune?.code,
    };
    if (plan.secteur || plan.partenaire || plan.statut) {
      const options = await queryOverviewOptions(user, reference);
      for (const [field, values] of [
        ["secteur", options.secteurs],
        ["partenaire", options.partenaires],
        ["statut", options.statuts],
      ] as const) {
        const term = plan[field];
        if (!term) continue;
        const matches = values.filter(value => normalizeAssistantText(value) === normalizeAssistantText(term));
        const match = matches.find(value => value === term) ?? (matches.length === 1 ? matches[0] : undefined);
        if (!match) {
          res.json({ message: "Le critère demandé est introuvable ou ambigu dans votre périmètre. Utilisez son libellé exact.", groups: [] });
          return;
        }
        filters[field] = match;
      }
    }

    const { total, groups, groupCount } = await queryAssistantSummary(user, reference, filters, plan);
    const context = [
      province?.name,
      commune?.name,
      plan.searchTerm,
      filters.secteur,
      filters.partenaire,
      filters.statut,
      plan.stage && stageTitles[plan.stage],
      plan.alert && META_ALERTES[plan.alert].libelle,
      plan.fromYear === plan.toYear ? plan.fromYear
        : plan.fromYear && plan.toYear ? `${plan.fromYear}–${plan.toYear}`
          : plan.fromYear ? `Depuis ${plan.fromYear}` : plan.toYear ? `Jusqu’en ${plan.toYear}` : null,
    ].filter(Boolean).join(" · ");
    const measures = [
      `${countFormat.format(total.nombre)} ${total.nombre === 1 ? "convention" : "conventions"}`,
      ...(plan.metric === null || plan.metric === "budget" ? [`budget alloué ${amountFormat.format(total.budget)}`] : []),
      ...(plan.metric === null || plan.metric === "contribution" ? [`contribution de la Région ${amountFormat.format(total.contribution)}`] : []),
    ];
    const notes = [
      plan.fromYear || plan.toYear || plan.group === "annee"
        ? "Période selon la date de visa ou, pour les dossiers en cours de visa ou de signature, la date de session." : null,
      plan.group && ["commune", "province", "partenaire"].includes(plan.group)
        ? "Une convention peut appartenir à plusieurs groupes. Son montant entier figure dans chaque groupe concerné et une seule fois dans le total." : null,
      plan.group && groupCount > groups.length ? `${groups.length} groupes affichés sur ${groupCount}.` : null,
    ].filter(Boolean);
    res.json(assertValidApiResponse(AskConventionsAssistantResponse, {
      message: `${context ? `${context}\n` : ""}${measures.join(" · ")}.${notes.length ? `\n${notes.join(" ")}` : ""}`,
      groups: groups.map(row => ({
        label: plan.group === "province" ? provinceByCode.get(row.label)?.name ?? row.label
          : plan.group === "commune" ? communeByCode.get(row.label)?.name ?? row.label : row.label,
        nombre: row.nombre,
        ...(plan.metric === null || plan.metric === "budget" ? { budget: Number(row.budget) } : {}),
        ...(plan.metric === null || plan.metric === "contribution" ? { contribution: Number(row.contribution) } : {}),
      })),
    }));
  } catch (error) {
    if (error instanceof AssistantProviderUnavailableError) {
      res.status(503).json({ error: "L’interprétation IA n’est pas activée ou est temporairement indisponible." });
      return;
    }
    throw error;
  }
});

export default router;
