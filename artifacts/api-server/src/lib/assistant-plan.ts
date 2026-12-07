import { z } from "zod";
import { NIVEAUX_ALERTE } from "./alertes.ts";

// Keep synchronized with /assistant/conventions in lib/api-spec/openapi.yaml.
const QUESTION_MIN_LENGTH = 3;
const QUESTION_MAX_LENGTH = 450;

export const assistantGroup = z.enum(["province", "commune", "secteur", "partenaire", "statut", "annee"]);
const textFilter = z.string().trim().min(1).max(150).nullable();
const year = z.number().int().min(1900).max(2200).nullable();
export const assistantPlan = z.strictObject({
  supported: z.boolean(),
  group: assistantGroup.nullable(),
  province: textFilter,
  commune: textFilter,
  searchTerm: textFilter,
  secteur: textFilter,
  partenaire: textFilter,
  statut: textFilter,
  stage: z.enum(["visees", "enCoursDeVisa", "enCoursDeSignature", "autres"]).nullable(),
  fromYear: year,
  toYear: year,
  alert: z.enum(NIVEAUX_ALERTE).nullable(),
  metric: z.enum(["nombre", "budget", "contribution"]).nullable(),
});

export type AssistantPlan = z.infer<typeof assistantPlan>;
export const assistantQuestion = z.strictObject({
  question: z.string().trim().min(QUESTION_MIN_LENGTH).max(QUESTION_MAX_LENGTH),
});

const emptyPlan: AssistantPlan = {
  supported: false,
  group: null,
  province: null,
  commune: null,
  searchTerm: null,
  secteur: null,
  partenaire: null,
  statut: null,
  stage: null,
  fromYear: null,
  toYear: null,
  alert: null,
  metric: null,
};

export function normalizeAssistantText(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[’]/gu, "'").replace(/\s+/gu, " ").trim();
}

export function planAssistantQuestionLocally(question: string): AssistantPlan {
  const plan = { ...emptyPlan };
  const value = normalizeAssistantText(question);
  if (/\b(?:supprim\w*|modifi\w*|cre\w*|ajout\w*|export\w*|telecharg\w*|ecri\w*|envoi\w*|liste des|donne moi la liste|liste moi|affiche la liste|dossiers individuels|identifiants?)\b/u.test(value)) {
    return plan;
  }
  const groups = [...value.matchAll(/\bpar\s+(province|commune|secteur|partenaire|statut|annee)s?\b/gu)];
  if (groups.length > 1 || /\b(sauf|exclu\w*|hors perimetre|mois|trimestre|aujourd'hui|cette annee|cette semaine|mon service|ma division|ma direction|sans date)\b/u.test(value)) return plan;
  const stages = [
    ["enCoursDeVisa", /\ben cours de visa\b/u],
    ["enCoursDeSignature", /\ben cours de signature\b/u],
    ["visees", /\bvisees?\b/u],
    ["autres", /\bapprouvees?(?: par le conseil)?\b/u],
  ] as const;
  const matchingStages = stages.filter(([, pattern]) => pattern.test(value));
  if (matchingStages.length > 1 || /\b(?:non (?:visees?|approuvees?)|annulees?|rejetees?|resiliees?|cloturees?)\b/u.test(value)) return plan;
  plan.group = groups[0] ? assistantGroup.parse(groups[0][1]) : null;

  const relationSearch = /\b(?:en relation avec|en lien avec|liees? a|relatives? a|concernant|au sujet de|a propos de)\s+(.+?)(?=\s+(?:(?:en|depuis|avant|apres)\s+\d{4}|entre\s+\d{4})|[?.!]*$)/u.exec(value);
  if (relationSearch) {
    const term = relationSearch[1]!.trim().replace(/^["«]\s*|\s*["»]$/gu, "");
    if (!term || term.length > 150) return plan;
    plan.searchTerm = term;
  }

  plan.metric = /\bcontributions?\b/u.test(value) ? "contribution"
    : /\b(budget|budgets|investissement|montants?)\b/u.test(value) ? "budget"
      : /\b(combien|nombre|repartitions?)\b/u.test(value) ? "nombre" : null;
  plan.stage = matchingStages[0]?.[0] ?? null;
  if (/\b(en retard|hors echeance|echeances? depassees?)\b/u.test(value)) plan.alert = "EN_RETARD";
  else if (/\b(31 a 60 jours|a preparer)\b/u.test(value)) plan.alert = "A_PREPARER";
  else if (/\b(?:dans les|sous|0 a) 30 jours\b|\ba declencher\b/u.test(value)) plan.alert = "A_DECLENCHER";
  else if (/\bcomites? (?:de suivi )?tenus?\b/u.test(value)) plan.alert = "TENU";
  else if (/\bfrequence conditionnelle\b/u.test(value)) plan.alert = "A_SURVEILLER";
  else if (/\becheances? non renseignees?\b/u.test(value)) plan.alert = "A_QUALIFIER";
  else if (/\becheances?\b/u.test(value)) return plan;

  const years = value.match(/\b(?:19|20|21|22)\d{2}\b/gu)?.map(Number) ?? [];
  if (years.length > 2 || years.some(y => y > 2200)) return plan;
  if (years.length === 2) {
    if (!/\b(?:de|entre)\s+\d{4}\s+(?:a|et)\s+\d{4}\b|\b\d{4}\s*[-–]\s*\d{4}\b/u.test(value) || years[0]! > years[1]!) return plan;
    [plan.fromYear, plan.toYear] = years as [number, number];
  } else if (years.length === 1) {
    const yearValue = years[0]!;
    if (/\bavant\s+\d{4}\b/u.test(value)) plan.toYear = yearValue - 1;
    else if (/\b(apres|depuis)\s+\d{4}\b/u.test(value)) plan.fromYear = yearValue + (/\bapres\s+\d{4}\b/u.test(value) ? 1 : 0);
    else plan.fromYear = plan.toYear = yearValue;
  }

  const filters = value.replace(/\bpar\s+(province|commune|secteur|partenaire|statut|annee)s?\b/gu, "");
  const cleaned = question.replace(/[?!.]+$/gu, "");
  for (const field of ["province", "commune", "secteur", "partenaire", "statut"] as const) {
    if (!new RegExp(`\\b${field}\\b`, "u").test(filters)) continue;
    const match = new RegExp(`\\b${field}(?:\\s+(?:de|du|des|avec)\\s+|\\s+d['’]|\\s+)(.+?)(?=\\s+(?:(?:en|depuis|avant|après)\\s+\\d{4}|entre\\s+\\d{4}|par\\s+(?:province|commune|secteur|partenaire|statut|année))|$)`, "iu").exec(cleaned);
    if (!match || /^par\b/iu.test(match[1]!)) return plan;
    plan[field] = match[1]!.trim().replace(/^["«]\s*|\s*["»]$/gu, "");
  }
  // A place introduced only by a preposition is ambiguous in the local parser.
  if (/\b(?:a|dans)\s+(?!terme\b|declencher\b|preparer\b|tenir\b|la province\b|la commune\b|les \d+ jours\b)(?:[a-z]|la |le )/u.test(value)
      && !plan.commune && !plan.province && !plan.alert) return plan;

  // Fail closed rather than silently ignoring an unrecognised business criterion.
  let remaining = value;
  for (const field of ["province", "commune", "secteur", "partenaire", "statut"] as const) {
    if (plan[field]) remaining = remaining.replace(normalizeAssistantText(plan[field]!), "");
  }
  if (plan.searchTerm) remaining = remaining.replace(plan.searchTerm, "");
  const allowedWords = new Set((
    "quel quelle quels quelles est sont le la les du de des d l un une et en a au aux " +
    "combien nombre repartition repartitions total totaux toutes tous convention conventions budget budgets global globale " +
    "alloue allouee alloues allouees investissement investissements montant montants contribution contributions " +
    "region regional regionale regionales regionaux pour par province provinces commune communes secteur secteurs " +
    "partenaire partenaires statut statuts annee annees " +
    "fais faire donne donner moi une synthese bilan cours visa signature vise visee visees vises approuve approuvee approuvees approuves conseil " +
    "avant apres depuis entre jusqu jusquen retard hors echeance echeances depassee depassees " +
    "sous dans jours preparer declencher comite comites suivi tenu tenus frequence conditionnelle non renseignee renseignees " +
    "relation relations lien liens liee liees relative relatives concernant sujet propos avec"
  ).split(" "));
  if (remaining.replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(/\s+/u)
    .some(word => !/^\d{4}$|^0$|^30$|^31$|^60$/u.test(word) && !allowedWords.has(word))) return emptyPlan;

  plan.supported = /\b(?:conventions?|budget|contributions?|synthese|bilan|montant|investissement)\b/u.test(value)
    && !/\bnon visees?\b/u.test(value);
  const parsed = assistantPlan.safeParse(plan);
  return parsed.success ? parsed.data : emptyPlan;
}

const instructions = `Transforme la question en plan de consultation selon le schéma JSON. Déclare supported=false si la question demande des dossiers individuels, une écriture, une exclusion, un périmètre d'accès, un critère ou une comparaison impossible à représenter. Aucune requête SQL ni donnée réelle. Mets null pour les critères absents. fromYear et toYear sont inclusives. Un regroupement par dimension ne remplit pas son filtre. Recopie le nom exact demandé pour province, commune, secteur, partenaire ou statut précis. Pour une demande générale « en relation avec », « concernant » ou « au sujet de », place le terme recherché dans searchTerm ; n'en fais un filtre province/commune que si la question nomme explicitement ce type de territoire. Pour les étapes visées, en cours de visa, en cours de signature utilise stage. Pour une synthèse globale laisse metric à null. EN_RETARD correspond aux échéances dépassées, A_DECLENCHER à 0–30 j, A_PREPARER à 31–60 j. Si une précision demandée ne peut être représentée, réponds supported=false.`;

export class AssistantProviderUnavailableError extends Error {
  constructor() {
    super("Le service d’assistance IA n’est pas disponible.");
    this.name = "AssistantProviderUnavailableError";
  }
}

export async function interpretAssistantQuestion(question: string): Promise<AssistantPlan> {
  const local = planAssistantQuestionLocally(question);
  // No model request or credit usage unless an administrator explicitly enables it.
  if (local.supported || process.env.CONVENTIONS_ASSISTANT_AI_ENABLED !== "true") return local;
  if (!process.env.AI_INTEGRATIONS_OPENAI_BASE_URL || !process.env.AI_INTEGRATIONS_OPENAI_API_KEY) {
    throw new AssistantProviderUnavailableError();
  }

  try {
    const { openai } = await import("@workspace/integrations-openai-ai-server");
    const { $schema: _schema, ...schema } = z.toJSONSchema(assistantPlan);
    const response = await openai.responses.create({
      model: "gpt-6-luna",
      instructions,
      input: question,
      store: false,
      max_output_tokens: 8192,
      text: { format: { type: "json_schema", name: "conventions_filters", strict: true, schema } },
    }, { signal: AbortSignal.timeout(8000) });
    const result = assistantPlan.safeParse(JSON.parse(response.output_text));
    if (!result.success) throw new AssistantProviderUnavailableError();
    return result.data;
  } catch (error) {
    if (error instanceof AssistantProviderUnavailableError) throw error;
    throw new AssistantProviderUnavailableError();
  }
}
