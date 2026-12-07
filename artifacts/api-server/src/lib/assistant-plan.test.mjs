import assert from "node:assert/strict";
import test from "node:test";
import {
  AssistantProviderUnavailableError,
  assistantQuestion,
  interpretAssistantQuestion,
  planAssistantQuestionLocally,
} from "./assistant-plan.ts";

test("le parseur local reconnaît les indicateurs, regroupements et années explicites", () => {
  const plan = planAssistantQuestionLocally("Quel est le budget alloué par province en 2026 ?");
  assert.equal(plan.supported, true);
  assert.equal(plan.group, "province");
  assert.equal(plan.metric, "budget");
  assert.equal(plan.fromYear, 2026);
  assert.equal(plan.toYear, 2026);
});

test("une demande de répartition des conventions par province donne le nombre par province", () => {
  const plan = planAssistantQuestionLocally("répartition des conventions par province");
  assert.equal(plan.supported, true);
  assert.equal(plan.group, "province");
  assert.equal(plan.metric, "nombre");
});

test("les alertes reconnues sont converties en filtres métier existants", () => {
  const plan = planAssistantQuestionLocally("Combien de conventions sont en retard ?");
  assert.equal(plan.supported, true);
  assert.equal(plan.metric, "nombre");
  assert.equal(plan.alert, "EN_RETARD");
});

test("les demandes ambiguës, de liste ou de modification restent hors périmètre", () => {
  for (const question of [
    "Donne moi la liste des conventions",
    "Supprime la convention 123",
    "Compare les échéances mensuelles",
    "Combien de conventions par province et par secteur ?",
    "Combien de conventions en 2026 et 2025 ?",
    "Quel est le budget des infrastructures ?",
    "Combien de conventions sans partenaire ?",
    "Combien de conventions non approuvées ?",
  ]) {
    assert.equal(planAssistantQuestionLocally(question).supported, false, question);
  }
});

test("le contrat de question refuse les propriétés inattendues et les longueurs invalides", () => {
  assert.equal(assistantQuestion.safeParse({ question: "Combien de conventions ?" }).success, true);
  assert.equal(assistantQuestion.safeParse({ question: "a" }).success, false);
  assert.equal(assistantQuestion.safeParse({ question: "Combien de conventions ?", sql: "SELECT *" }).success, false);
});

test("les questions reconnues fonctionnent sans activer de fournisseur externe", async () => {
  const previous = process.env.CONVENTIONS_ASSISTANT_AI_ENABLED;
  delete process.env.CONVENTIONS_ASSISTANT_AI_ENABLED;
  try {
    const plan = await interpretAssistantQuestion("Combien de conventions sont en retard ?");
    assert.equal(plan.supported, true);
    assert.equal(plan.alert, "EN_RETARD");
  } finally {
    if (previous === undefined) delete process.env.CONVENTIONS_ASSISTANT_AI_ENABLED;
    else process.env.CONVENTIONS_ASSISTANT_AI_ENABLED = previous;
  }
});

test("l’activation sans intégration configurée échoue sans envoyer de requête externe", async () => {
  const previous = {
    enabled: process.env.CONVENTIONS_ASSISTANT_AI_ENABLED,
    baseUrl: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL,
    apiKey: process.env.AI_INTEGRATIONS_OPENAI_API_KEY,
  };
  process.env.CONVENTIONS_ASSISTANT_AI_ENABLED = "true";
  delete process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
  delete process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
  try {
    await assert.rejects(
      interpretAssistantQuestion("Analyse les tendances du financement sur plusieurs périodes"),
      AssistantProviderUnavailableError,
    );
  } finally {
    if (previous.enabled === undefined) delete process.env.CONVENTIONS_ASSISTANT_AI_ENABLED;
    else process.env.CONVENTIONS_ASSISTANT_AI_ENABLED = previous.enabled;
    if (previous.baseUrl === undefined) delete process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
    else process.env.AI_INTEGRATIONS_OPENAI_BASE_URL = previous.baseUrl;
    if (previous.apiKey === undefined) delete process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
    else process.env.AI_INTEGRATIONS_OPENAI_API_KEY = previous.apiKey;
  }
});
