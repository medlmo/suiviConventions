import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { expect, test } from "@playwright/test";

const adminPassword = process.env.E2E_ADMIN_PASSWORD;
if (!adminPassword) {
  throw new Error("Le mot de passe de test est fourni par e2e/run.mjs.");
}
const baseURL = process.env.E2E_BASE_URL;
if (!baseURL) {
  throw new Error("E2E_BASE_URL est défini par e2e/run.mjs.");
}
const origin = new URL(baseURL).origin;
const fixturePassword = "E2e-Scoped-user-42!";
const apiRequire = createRequire(new URL("../../api-server/package.json", import.meta.url));
const ExcelJS = apiRequire("exceljs") as {
  Workbook: new () => {
    xlsx: { load(buffer: Buffer): Promise<void> };
    getWorksheet(name: string): {
      eachRow(callback: (row: { getCell(index: number): { value: unknown } }, rowNumber: number) => void): void;
    } | undefined;
  };
};

async function signIn(
  page: import("@playwright/test").Page,
  username = "admin",
  password = adminPassword!,
  landingHeading = "Synthèse des conventions",
) {
  await page.getByLabel("Nom d'utilisateur").fill(username);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByRole("heading", { name: landingHeading, exact: true })).toBeVisible();
}

async function postAsCurrentUser(
  page: import("@playwright/test").Page,
  path: string,
  data: Record<string, unknown>,
) {
  return page.request.post(new URL(`/api${path}`, baseURL).toString(), {
    data,
    headers: { origin },
  });
}

async function createPermissionFixtures(
  page: import("@playwright/test").Page,
  role: "chef_service" | "directeur",
  session = new Date().toISOString().slice(0, 10),
  outsideSession = session,
) {
  await page.goto("/");
  await signIn(page);

  const suffix = `${Date.now()}-${role}`;
  const ownTitle = `E2E périmètre autorisé ${suffix}`;
  const outsideTitle = `E2E autre périmètre ${suffix}`;
  const dgsScope = "Direction Générale des Services";
  const direction = "Direction des Affaires Financières, Territoriales et des Ressources";
  const division = "Division des Ressources Humaines et des Moyens Généraux";

  const ownResponse = await postAsCurrentUser(page, "/conventions", {
    nomConvention: ownTitle,
    objetConventionFr: "Convention fictive du périmètre autorisé",
    rattachement: dgsScope,
    responsableProjet: "Service Coopération",
    session,
  });
  const ownBody = await ownResponse.json();
  expect(ownResponse.status(), JSON.stringify(ownBody)).toBe(201);

  const outsideResponse = await postAsCurrentUser(page, "/conventions", {
    nomConvention: outsideTitle,
    objetConventionFr: "Convention fictive hors périmètre",
    rattachement: division,
    responsableProjet: "Service des Moyens Généraux",
    session: outsideSession,
  });
  const outsideBody = await outsideResponse.json();
  expect(outsideResponse.status(), JSON.stringify(outsideBody)).toBe(201);

  const username = `e2e-${role}-${suffix}`;
  const profile = role === "chef_service"
    ? { role, service: "Service Coopération" }
    : { role, direction };
  const accountResponse = await postAsCurrentUser(page, "/admin/users", {
    username,
    password: fixturePassword,
    ...profile,
  });
  const accountBody = await accountResponse.json();
  expect(accountResponse.status(), JSON.stringify(accountBody)).toBe(201);

  return {
    username,
    ownTitle,
    ownId: ownBody.id as number,
    outsideTitle,
    outsideId: outsideBody.id as number,
    outsideAssignment: { rattachement: division, responsableProjet: "Service des Moyens Généraux" },
  };
}

async function exportTitles(page: import("@playwright/test").Page): Promise<string[]> {
  await page.getByRole("button", { name: "Exporter", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Export Excel (.xlsx)" })).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    dialog.getByRole("button", { name: "Télécharger", exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^conventions-\d{4}-\d{2}-\d{2}\.xlsx$/);

  const filePath = await download.path();
  expect(filePath).toBeTruthy();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await readFile(filePath!));
  const sheet = workbook.getWorksheet("Conventions");
  expect(sheet).toBeTruthy();

  const titles: string[] = [];
  sheet!.eachRow((row, rowNumber) => {
    if (rowNumber > 1 && typeof row.getCell(1).value === "string") {
      titles.push(row.getCell(1).value as string);
    }
  });
  return titles;
}

test("une page protégée affiche une erreur de connexion puis refuse les mauvais identifiants", async ({ page }) => {
  await page.goto("/conventions");
  await expect(page.getByRole("heading", { name: "Bienvenue." })).toBeVisible();

  await page.getByLabel("Nom d'utilisateur").fill("admin");
  await page.locator("#password").fill("wrong-password");
  await page.getByRole("button", { name: "Se connecter" }).click();

  await expect(page.getByRole("alert")).toHaveText("Identifiant ou mot de passe incorrect.");
  await expect(page.getByRole("heading", { name: "Bienvenue." })).toBeVisible();
});

test("un administrateur crée une convention, la retrouve et se déconnecte", async ({ page }) => {
  const initialTitle = `اختبار آلي ${Date.now()}`;
  const updatedTitle = `${initialTitle} — modifiée`;

  await page.goto("/");
  await signIn(page);
  await page.getByRole("link", { name: "Toutes les conventions" }).click();
  await expect(page.getByRole("heading", { name: /^Conventions \(/ })).toBeVisible();
  await page.getByRole("link", { name: "Nouvelle Convention", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Nouvelle Convention", exact: true })).toBeVisible();

  await page.locator('textarea[name="nomConvention"]').fill(initialTitle);
  await page.locator('textarea[name="objetConventionFr"]').fill("Convention fictive créée par le test E2E");
  await page.getByTestId("select-rattachement").click();
  await page.getByRole("option", { name: "Direction Générale des Services" }).click();
  await page.getByTestId("select-responsable-projet").click();
  await page.getByRole("option", { name: "Service Coopération" }).click();
  await page.locator('input[name="session"]').fill("2026-01-15");

  await page.getByRole("button", { name: "Créer la convention" }).click();
  await expect(page).toHaveURL(/\/conventions\/\d+$/);
  await expect(page.getByRole("heading", { name: "Fiche Convention" })).toBeVisible();
  await expect(page.locator('textarea[name="nomConvention"]')).toHaveValue(initialTitle);

  await page.locator('textarea[name="nomConvention"]').fill(updatedTitle);
  await page.locator("form").getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page.getByText("Convention mise à jour", { exact: true })).toBeVisible();
  await expect(page.locator('textarea[name="nomConvention"]')).toHaveValue(updatedTitle);

  await page.getByRole("link", { name: "Toutes les conventions" }).click();
  await expect(page.getByTitle(updatedTitle)).toBeVisible();

  await page.getByRole("button", { name: "Se déconnecter" }).click();
  await expect(page.getByRole("heading", { name: "Bienvenue." })).toBeVisible();
});

test("un brouillon est comparé à la dernière version avant son enregistrement", async ({ page }) => {
  await page.goto("/");
  await signIn(page);
  const suffix = Date.now();
  const createdResponse = await postAsCurrentUser(page, "/conventions", {
    nomConvention: `E2E conflit ${suffix}`,
    objetConventionFr: "Convention fictive avant modification concurrente",
    rattachement: "Direction Générale des Services",
    responsableProjet: "Service Coopération",
    session: new Date().toISOString().slice(0, 10),
  });
  const created = await createdResponse.json();
  expect(createdResponse.status(), JSON.stringify(created)).toBe(201);

  await page.goto(`/conventions/${created.id}`);
  await expect(page.locator('textarea[name="nomConvention"]')).toHaveValue(`E2E conflit ${suffix}`);
  const draftTitle = `E2E brouillon ${suffix}`;
  const draftDescription = `Texte rédigé dans le brouillon ${suffix}`;
  const serverTitle = `E2E autre version ${suffix}`;
  const serverDescription = `Texte écrit par un autre utilisateur ${suffix}`;
  await page.locator('textarea[name="nomConvention"]').fill(draftTitle);
  await page.locator('textarea[name="objetConventionFr"]').fill(draftDescription);

  const concurrentUpdate = await page.request.patch(new URL(`/api/conventions/${created.id}`, baseURL).toString(), {
    data: {
      version: created.version,
      nomConvention: serverTitle,
      objetConventionFr: serverDescription,
    },
    headers: { origin },
  });
  const concurrentBody = await concurrentUpdate.json();
  expect(concurrentUpdate.status(), JSON.stringify(concurrentBody)).toBe(200);

  await page.locator("form").getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Votre brouillon est conservé");
  await page.getByRole("button", { name: "Comparer les versions" }).click();
  const conflictDialog = page.getByRole("dialog");
  await expect(conflictDialog.getByRole("heading", { name: "La convention a changé" })).toBeVisible();
  await conflictDialog.locator("fieldset").nth(0).locator('input[value="server"]').check();
  await conflictDialog.locator("fieldset").nth(1).locator('input[value="draft"]').check();
  await conflictDialog.getByRole("button", { name: "Reprendre mon brouillon" }).click();

  await expect(page.locator('textarea[name="nomConvention"]')).toHaveValue(serverTitle);
  await expect(page.locator('textarea[name="objetConventionFr"]')).toHaveValue(draftDescription);
  await page.locator("form").getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page.getByText("Convention mise à jour", { exact: true })).toBeVisible();

  const savedResponse = await page.request.get(new URL(`/api/conventions/${created.id}`, baseURL).toString());
  const saved = await savedResponse.json();
  expect(savedResponse.status()).toBe(200);
  expect(saved.nomConvention).toBe(serverTitle);
  expect(saved.objetConventionFr).toBe(draftDescription);
  await page.request.delete(new URL(`/api/conventions/${created.id}?version=${saved.version}`, baseURL).toString(), {
    headers: { origin },
  });
});

test("un échec de déconnexion masque la session dans tous les onglets jusqu’à confirmation", async ({ page }) => {
  await page.goto("/");
  await signIn(page);
  await page.route("**/api/auth/logout", route => route.abort());
  await page.getByRole("button", { name: "Se déconnecter" }).click();
  await expect(page.getByRole("heading", { name: "Déconnexion non confirmée" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Bienvenue." })).toHaveCount(0);

  const stillValidSession = await page.request.get(new URL("/api/auth/me", baseURL).toString());
  expect(stillValidSession.status()).toBe(200);

  const secondPage = await page.context().newPage();
  await secondPage.goto("/");
  await expect(secondPage.getByRole("heading", { name: "Déconnexion non confirmée" })).toBeVisible();
  await page.unroute("**/api/auth/logout");
  await page.getByRole("button", { name: "Réessayer la déconnexion" }).click();
  await expect(page.getByRole("heading", { name: "Bienvenue." })).toBeVisible();
  await expect(secondPage.getByRole("heading", { name: "Bienvenue." })).toBeVisible();
  await secondPage.close();
});

test("une session déjà révoquée permet de confirmer la déconnexion côté interface", async ({ page }) => {
  await page.goto("/");
  await signIn(page);
  const revoked = await page.request.post(new URL("/api/auth/logout", baseURL).toString(), {
    headers: { origin },
  });
  expect(revoked.status()).toBe(204);

  await page.getByRole("button", { name: "Se déconnecter" }).click();
  await expect(page.getByRole("heading", { name: "Bienvenue." })).toBeVisible();
});

test("l’assistant répond sur les pages de pilotage sans conserver la conversation", async ({ page }) => {
  await page.goto("/");
  await signIn(page);
  await expect(page.getByRole("button", { name: "Assistant IA" })).toBeVisible();
  await page.getByRole("button", { name: "Assistant IA" }).click();
  await expect(page.getByRole("heading", { name: "Assistant des conventions" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Votre question" })).toBeVisible();

  const [response] = await Promise.all([
    page.waitForResponse(response =>
      response.url().includes("/api/assistant/conventions") && response.request().method() === "POST"),
    page.getByRole("button", { name: "Combien de conventions sont en retard ?" }).click(),
  ]);
  expect(response.status()).toBe(200);
  const answer = await response.json();
  await expect(page.getByRole("log").getByText(answer.message, { exact: true })).toBeVisible();

  await page.getByRole("textbox", { name: "Votre question" }).fill("répartition des conventions par province");
  const [repartitionResponse] = await Promise.all([
    page.waitForResponse(response =>
      response.url().includes("/api/assistant/conventions") && response.request().method() === "POST"),
    page.getByRole("button", { name: "Envoyer la question" }).click(),
  ]);
  expect(repartitionResponse.status()).toBe(200);
  const repartition = await repartitionResponse.json();
  expect(repartition.message).not.toContain("Précisez l’indicateur");
  await expect(page.getByRole("log").getByText(repartition.message, { exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("button", { name: "Assistant IA" })).toBeVisible();
  await page.getByRole("button", { name: "Assistant IA" }).click();
  await expect(page.getByRole("log").getByText(answer.message, { exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Toutes les conventions" }).click();
  await expect(page.getByRole("button", { name: "Assistant IA" })).toBeVisible();
});

test("le tableau de bord et la liste restent consultables sur mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await signIn(page);
  await expect(page.getByRole("heading", { name: "Synthèse des conventions", exact: true })).toBeVisible();

  const noHorizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );
  expect(noHorizontalOverflow).toBe(true);

  await page.locator("header").getByRole("button").first().click();
  await page.getByRole("link", { name: "Toutes les conventions" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /^Conventions \(/ })).toBeVisible();
});

test("un chef de service reste limité à son périmètre dans la liste, les fiches et l’export", async ({ page }) => {
  test.setTimeout(90_000);
  const fixtures = await createPermissionFixtures(page, "chef_service", "2024-01-01", "2024-06-15");
  await page.getByRole("button", { name: "Se déconnecter" }).click();
  await expect(page.getByRole("heading", { name: "Bienvenue." })).toBeVisible();
  await page.goto("/");
  await signIn(page, fixtures.username, fixturePassword);
  await page.goto("/conventions");

  await expect(page.getByTitle(fixtures.ownTitle)).toBeVisible();
  await expect(page.getByTitle(fixtures.outsideTitle)).toHaveCount(0);

  await page.goto(`/conventions/${fixtures.outsideId}`);
  await expect(page.getByText("Cette convention est introuvable.", { exact: true })).toBeVisible();

  const deniedCreation = await postAsCurrentUser(page, "/conventions", {
    nomConvention: `E2E création refusée ${Date.now()}`,
    objetConventionFr: "Tentative de création hors périmètre",
    ...fixtures.outsideAssignment,
    session: new Date().toISOString().slice(0, 10),
  });
  expect(deniedCreation.status()).toBe(403);

  const derniereSession = `E2E dernière session ${fixtures.username}`;
  const anneeSuivante = `E2E année suivante ${fixtures.username}`;
  for (const [nomConvention, session] of [[derniereSession, "2024-12-31"], [anneeSuivante, "2025-01-01"]]) {
    const convention = await postAsCurrentUser(page, "/conventions", {
      nomConvention,
      objetConventionFr: "Convention fictive du même service à une autre session",
      rattachement: "Direction Générale des Services",
      responsableProjet: "Service Coopération",
      session,
    });
    expect(convention.status(), await convention.text()).toBe(201);
  }

  await page.goto("/conventions");
  await expect(page.getByTitle(anneeSuivante)).toBeVisible();
  const filtreSession = page.getByRole("combobox", { name: "Session", exact: true });
  await filtreSession.click();
  await expect(page.getByRole("option", { name: "Toute l’année 2024" })).toBeVisible();
  await expect(page.getByRole("option", { name: "15/06/2024" })).toHaveCount(0);
  await page.getByRole("option", { name: "Toute l’année 2024" }).click();
  await expect(page.getByTitle(fixtures.ownTitle)).toBeVisible();
  await expect(page.getByTitle(derniereSession)).toBeVisible();
  await expect(page.getByTitle(anneeSuivante)).toHaveCount(0);
  await expect(page.getByTitle(fixtures.outsideTitle)).toHaveCount(0);
  await expect(page).toHaveURL(/anneeSession=2024/);

  const recherche = page.getByPlaceholder(/^Rechercher/);
  await recherche.fill(fixtures.ownTitle);
  await expect(page.getByTitle(derniereSession)).toHaveCount(0);
  const ownRow = page.getByRole("row").filter({ has: page.getByTitle(fixtures.ownTitle) });
  await ownRow.getByRole("link", { name: "Ouvrir" }).click();
  await expect(page).toHaveURL(new RegExp(`/conventions/${fixtures.ownId}\\?anneeSession=2024$`));
  await page.goBack();
  await expect(recherche).toHaveValue(fixtures.ownTitle);
  await expect(filtreSession).toHaveText("Toute l’année 2024");
  await ownRow.getByRole("link", { name: "Ouvrir" }).click();
  await page.getByRole("button", { name: "Retour à la liste" }).click();
  await expect(recherche).toHaveValue(fixtures.ownTitle);
  await expect(filtreSession).toHaveText("Toute l’année 2024");
  await expect(page.getByTitle(fixtures.ownTitle)).toBeVisible();
  await expect(page.getByTitle(derniereSession)).toHaveCount(0);
  await recherche.clear();
  await expect(page.getByTitle(derniereSession)).toBeVisible();
  await expect(page.getByTitle(anneeSuivante)).toHaveCount(0);

  await page.reload();
  await expect(recherche).toHaveValue("");
  await expect(page.getByTitle(derniereSession)).toBeVisible();
  await expect(filtreSession).toHaveText("Toute l’année 2024");
  await expect(page.getByTitle(anneeSuivante)).toHaveCount(0);

  const titles = await exportTitles(page);
  expect(titles).toContain(fixtures.ownTitle);
  expect(titles).toContain(derniereSession);
  expect(titles).not.toContain(anneeSuivante);
  expect(titles).not.toContain(fixtures.outsideTitle);

  await filtreSession.click();
  await page.getByRole("option", { name: "01/01/2024" }).click();
  await expect(page).toHaveURL(/dateSession=2024-01-01/);
  await expect(page).not.toHaveURL(/anneeSession=/);
  await expect(page.getByTitle(fixtures.ownTitle)).toBeVisible();
  await expect(page.getByTitle(derniereSession)).toHaveCount(0);
  await page.getByPlaceholder(/^Rechercher/).fill("E2E convention sans aucun résultat");
  await expect(page.getByRole("table").getByText("Aucune convention ne correspond à cette sélection.")).toBeVisible();

  await page.getByTitle("Effacer les filtres", { exact: true }).click();
  await expect(page).not.toHaveURL(/dateSession=|anneeSession=/);
  await expect(filtreSession).toHaveText("Toutes les sessions");
  await expect(page.getByTitle(anneeSuivante)).toBeVisible();

  const dateInvalide = await page.request.get(new URL("/api/conventions?dateSession=2026-02-30", origin).toString());
  expect(dateInvalide.status()).toBe(400);
  const anneeInvalide = await page.request.get(new URL("/api/conventions?anneeSession=0000", origin).toString());
  expect(anneeInvalide.status()).toBe(400);

  await page.setViewportSize({ width: 390, height: 844 });
  await filtreSession.click();
  await page.getByRole("option", { name: "Toute l’année 2024" }).click();
  await expect(filtreSession).toHaveText("Toute l’année 2024");
  await recherche.fill(fixtures.ownTitle);
  await page.getByRole("link").filter({ hasText: fixtures.ownTitle }).click();
  await page.getByRole("button", { name: "Retour à la liste" }).click();
  await expect(recherche).toHaveValue(fixtures.ownTitle);
  await expect(filtreSession).toHaveText("Toute l’année 2024");
});

test("un directeur peut lire et exporter tout le portefeuille sans pouvoir créer", async ({ page }) => {
  const fixtures = await createPermissionFixtures(page, "directeur");
  await page.getByRole("button", { name: "Se déconnecter" }).click();
  await expect(page.getByRole("heading", { name: "Bienvenue." })).toBeVisible();
  await page.goto("/");
  await signIn(page, fixtures.username, fixturePassword, "Overview");
  await page.goto("/conventions");

  await expect(page.getByTitle(fixtures.ownTitle)).toBeVisible();
  await expect(page.getByTitle(fixtures.outsideTitle)).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Session", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Nouvelle Convention", exact: true })).toHaveCount(0);

  const listeFiltree = await page.request.get(new URL("/api/conventions?dateSession=2026-02-03", origin).toString());
  expect(listeFiltree.status()).toBe(403);
  const exportFiltre = await postAsCurrentUser(page, "/conventions/export", {
    columns: ["nomConvention"],
    filters: { dateSession: "2026-02-03" },
  });
  expect(exportFiltre.status()).toBe(403);
  const listeParAnnee = await page.request.get(new URL("/api/conventions?anneeSession=2024", origin).toString());
  expect(listeParAnnee.status()).toBe(403);
  const exportParAnnee = await postAsCurrentUser(page, "/conventions/export", {
    columns: ["nomConvention"],
    filters: { anneeSession: "2024" },
  });
  expect(exportParAnnee.status()).toBe(403);
  const optionsFiltres = await page.request.get(new URL("/api/conventions/options-filtres", origin).toString());
  expect(optionsFiltres.status()).toBe(200);
  expect(await optionsFiltres.json()).not.toHaveProperty("sessions");

  const deniedCreation = await postAsCurrentUser(page, "/conventions", {
    nomConvention: `E2E création directeur refusée ${Date.now()}`,
    objetConventionFr: "Tentative de création par un directeur",
    rattachement: fixtures.outsideAssignment.rattachement,
    responsableProjet: fixtures.outsideAssignment.responsableProjet,
    session: new Date().toISOString().slice(0, 10),
  });
  expect(deniedCreation.status()).toBe(403);

  const titles = await exportTitles(page);
  expect(titles).toContain(fixtures.ownTitle);
  expect(titles).toContain(fixtures.outsideTitle);
});

test("les tris avec égalités paginent sans doublon et la fiche restitue la page et le tri", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await signIn(page);
  const prefix = `PortefeuilleE2E${Date.now()}`;
  const ids: number[] = [];
  for (let index = 0; index < 80; index++) {
    const created = await postAsCurrentUser(page, "/conventions", {
      nomConvention: `${prefix} ${String(index).padStart(2, "0")}`,
      objetConventionFr: "Test de pagination",
      rattachement: "Direction Générale des Services",
      responsableProjet: "Service Coopération",
      session: "2024-06-01",
      prochaineEcheance: `2026-05-0${index % 3 + 1}`,
      statutConvention: ["En cours", "Résiliée", "Arrivée à terme"][index % 3],
    });
    expect(created.status()).toBe(201);
    ids.push((await created.json()).id);
  }
  for (const tri of ["urgence", "prochaineEcheance", "statutConvention", "responsableProjet"]) {
    const seen: number[] = [];
    for (let p = 1; p <= 4; p++) {
      const params = { q: prefix, tri, pageSize: 25, page: p };
      const response = await page.request.get("/api/conventions", { params });
      expect(response.status()).toBe(200);
      const result = await response.json();
      expect(result.total).toBe(ids.length);
      seen.push(...result.items.map((row: { id: number }) => row.id));
    }
    expect(seen.toSorted((a, b) => a - b), tri).toEqual(ids);
  }

  await page.goto("/conventions");
  const search = page.getByPlaceholder(/^Rechercher/);
  await search.fill(prefix);
  await expect(page.getByText("Affichage 1 à 25 sur 80")).toBeVisible();
  await page.getByRole("columnheader", { name: "Convention", exact: true }).click();
  await expect(page.getByRole("table").getByRole("row").nth(1)).toContainText(`${prefix} 00`);
  await page.getByRole("button", { name: "Suivant" }).click();
  const secondPage = page.getByRole("table").getByRole("row").nth(1);
  await expect(secondPage).toContainText(`${prefix} 25`);
  await secondPage.getByRole("link", { name: "Ouvrir" }).click();
  await page.getByRole("button", { name: "Retour à la liste" }).click();
  await expect(search).toHaveValue(prefix);
  await expect(page.getByText("Affichage 26 à 50 sur 80")).toBeVisible();
  await expect(secondPage).toContainText(`${prefix} 25`);
});

test("la vue régionale suit le redimensionnement sans annuler le zoom manuel", async ({ page }) => {
  await page.goto("/");
  await signIn(page);
  await page.goto("/overview");
  const map = page.locator(".overview-regional-map");
  const labels = map.locator("svg text");
  await expect(labels).toHaveCount(6);
  const resize = async (width: number) => {
    await map.evaluate((element, nextWidth) => { element.style.width = nextWidth + "px"; }, width);
    await expect.poll(() => map.locator("svg:has(text)").evaluate(element => element.getBoundingClientRect().width)).toBe(width);
  };
  for (const width of [320, 390, 499, 500, 760, 390]) {
    await resize(width);
    await expect.poll(() => labels.evaluateAll(nodes => nodes.filter(node => {
      const box = node.getBoundingClientRect();
      const frame = node.closest("svg")!.getBoundingClientRect();
      return box.left < frame.left - 1 || box.right > frame.right + 1;
    }).map(element => element.textContent)), { message: "Libellés hors cadre à " + width + " px" }).toEqual([]);
    await expect(map.locator('text[text-anchor="end"]')).toHaveCount(2);
  }
  await map.evaluate(element => { element.style.width = ""; });
  for (const [width, height] of [[390, 844], [844, 390], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => map.evaluate(element => element.querySelector("svg:has(text)")!.getBoundingClientRect().width === element.clientWidth)).toBe(true);
    await expect(map.locator(".leaflet-control-zoom-out")).toHaveClass(/leaflet-disabled/);
  }
  const zoomOut = map.locator(".leaflet-control-zoom-out");
  await expect(zoomOut).toHaveClass(/leaflet-disabled/);
  await map.locator(".leaflet-control-zoom-in").click();
  await expect(zoomOut).not.toHaveClass(/leaflet-disabled/);
  await resize(320);
  await expect(zoomOut).not.toHaveClass(/leaflet-disabled/);
  await page.getByRole("button", { name: "Recentrer la région" }).click();
  await expect(zoomOut).toHaveClass(/leaflet-disabled/);
});

test("un changement de profil dans un autre onglet masque les anciens résultats pendant le chargement", async ({ page }) => {
  const fixtures = await createPermissionFixtures(page, "chef_service");
  await page.goto("/conventions");
  const suffix = fixtures.ownTitle.split(" ").at(-1)!;
  await page.getByPlaceholder(/^Rechercher/).fill(suffix);
  await expect(page.getByTitle(fixtures.outsideTitle)).toBeVisible();

  const secondPage = await page.context().newPage();
  expect((await postAsCurrentUser(secondPage, "/auth/logout", {})).status()).toBe(204);
  await secondPage.goto("/");
  await expect(secondPage.getByLabel("Nom d'utilisateur")).toBeVisible();
  await page.route("**/api/auth/me", async route => {
    await new Promise(resolve => setTimeout(resolve, 650));
    await route.continue();
  });
  await page.route(/\/api\/conventions(\?|$)/, async route => {
    await new Promise(resolve => setTimeout(resolve, 850));
    await route.continue();
  });
  await page.evaluate(title => {
    window.addEventListener("storage", event => {
      if (event.key !== "conventions.login.changed") return;
      const checkForOldProfileData = () => {
        if (Array.from(document.querySelectorAll("[title]")).some(element => element.getAttribute("title") === title)) {
          document.body.dataset.ancienProfilVisible = "oui";
        }
      };
      requestAnimationFrame(() => {
        checkForOldProfileData();
        new MutationObserver(checkForOldProfileData).observe(document.body, {
          childList: true, attributes: true, subtree: true, attributeFilter: ["title"],
        });
      });
    });
  }, fixtures.outsideTitle);
  await signIn(secondPage, fixtures.username, fixturePassword);
  await expect(page.getByPlaceholder(/^Rechercher/)).toHaveValue("");
  await page.getByPlaceholder(/^Rechercher/).fill(suffix);
  await expect(page.getByTitle(fixtures.ownTitle)).toBeVisible();
  await expect(page.getByTitle(fixtures.outsideTitle)).toHaveCount(0);
  await expect(page.locator("body")).not.toHaveAttribute("data-ancien-profil-visible", "oui");
  await secondPage.close();
});

test("un 401 de la vérification de session au retour masque la synthèse", async ({ page }) => {
  await page.goto("/");
  await signIn(page);
  await page.waitForLoadState("networkidle");
  expect((await postAsCurrentUser(page, "/auth/logout", {})).status()).toBe(204);

  const sessionCheck = page.waitForResponse(response =>
    response.url().endsWith("/api/auth/me") && response.status() === 401);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
  await sessionCheck;
  await expect(page.getByLabel("Nom d'utilisateur")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Synthèse des conventions" })).toHaveCount(0);
});
