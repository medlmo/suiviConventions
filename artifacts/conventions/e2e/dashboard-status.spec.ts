import { expect, test } from "@playwright/test";

const stages = ["visees", "enCoursDeVisa", "enCoursDeSignature"] as const;
const number = new Intl.NumberFormat("fr-FR");
const money = (value: number) => `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(value)} MAD`;
const fixtures = [
  { statutConvention: "En cours d'exécution", montantGlobal: 1200000.50, contributionRegion: 320000.25 },
  { statutConvention: "En cours de visa", montantGlobal: 640000, contributionRegion: 100000 },
  { statutConvention: "En cours de signature", montantGlobal: 210000, contributionRegion: 45000 },
];

test("la synthèse globale additionne les trois statuts sans modifier les filtres et reste lisible à toutes les résolutions", async ({ page }, testInfo) => {
  await page.goto("/");
  await page.getByLabel("Nom d'utilisateur").fill("admin");
  await page.locator("#password").fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByRole("heading", { name: "Synthèse des conventions" })).toBeVisible();

  // The runner provides an isolated, disposable database: no business rows are touched.
  for (const [index, fixture] of fixtures.entries()) {
    const response = await page.request.post("/api/conventions", {
      headers: { origin: new URL(testInfo.project.use.baseURL!).origin },
      data: {
        ...fixture,
        nomConvention: `E2E synthèse ${index} ${Date.now()}`,
        objetConventionFr: "Objet fictif pour vérifier le tableau de bord",
        rattachement: "Direction Générale des Services",
        responsableProjet: "Service Coopération",
        session: "2026-01-15",
        dateVisa: index === 0 ? "2026-02-01" : null,
      },
    });
    expect(response.status(), await response.text()).toBe(201);
  }

  // A historical group must never leak into the three-status aggregate.
  // Injecting this response avoids creating a status no longer offered by the form.
  let zero = false;
  await page.route("**/api/conventions/resume", async route => {
    const response = await route.fetch();
    const data = await response.json();
    if (zero) {
      for (const stage of [...stages, "autres"]) {
        data.parEtape[stage] = {
          total: 0, montantGlobal: 0, contributionRegionTotale: 0,
          parPeriode: {
            avant2021: { total: 0, montantGlobal: 0, contributionRegionTotale: 0 },
            de2021A2026: { total: 0, montantGlobal: 0, contributionRegionTotale: 0 },
          },
        };
      }
    } else {
      data.parEtape.autres = {
        ...data.parEtape.autres, total: 7,
        montantGlobal: 9000000, contributionRegionTotale: 8000000,
      };
    }
    await route.fulfill({ response, json: data });
  });
  const result = page.waitForResponse("**/api/conventions/resume");
  await page.reload();
  const summary = await (await result).json();
  const expected = stages.reduce((sum, key) => {
    const stage = summary.parEtape[key];
    return {
      total: sum.total + stage.total,
      budget: sum.budget + stage.montantGlobal,
      contribution: sum.contribution + stage.contributionRegionTotale,
    };
  }, { total: 0, budget: 0, contribution: 0 });
  await expect(page.getByTestId("text-total-global")).toHaveText(number.format(expected.total));
  await expect(page.getByTestId("text-budget-global")).toHaveText(money(expected.budget));
  await expect(page.getByTestId("text-contribution-global")).toHaveText(money(expected.contribution));
  await expect(page.getByTestId("text-autres-statuts")).toContainText("7 conventions");

  for (const stage of stages) {
    await page.getByTestId(`button-filtre-${stage}-avant2021`).click();
    await expect(page.getByTestId(`link-total-${stage}`))
      .toHaveText(number.format(summary.parEtape[stage].parPeriode.avant2021.total));
    await expect(page.getByTestId(`link-total-${stage}`))
      .toHaveAttribute("href", `/conventions?etape=${stage}&periode=avant2021`);
    await expect(page.getByTestId("text-total-global")).toHaveText(number.format(expected.total));
    await expect(page.getByTestId("text-budget-global")).toHaveText(money(expected.budget));
    for (const other of stages.filter(key => key !== stage)) {
      await expect(page.getByTestId(`button-filtre-${other}-toutes`)).toHaveAttribute("aria-pressed", "true");
    }
    await page.getByTestId(`button-filtre-${stage}-toutes`).click();
  }

  const section = page.getByRole("region", { name: "Synthèse des conventions" });
  for (const width of [360, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await section.scrollIntoViewIfNeeded();
    expect(await section.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    for (const id of ["global", ...stages]) {
      const panel = page.getByTestId(`panel-statut-${id}`);
      expect(await panel.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    }
    await page.screenshot({ path: testInfo.outputPath(`statuts-${width}.png`) });
  }

  await page.getByTestId("button-filtre-enCoursDeSignature-de2021A2026").click();
  await page.getByTestId("link-total-enCoursDeSignature").click();
  await expect(page).toHaveURL(/\/conventions\?etape=enCoursDeSignature&periode=de2021A2026$/);

  zero = true;
  await page.goto("/");
  await expect(page.getByTestId("text-total-global")).toHaveText("0");
  await expect(page.getByTestId("text-budget-global")).toHaveText("0 MAD");
  await expect(page.getByTestId("text-global-ratio")).toHaveText("Aucune donnée financière");
  await expect(page.getByTestId("text-autres-statuts")).toHaveCount(0);
});
