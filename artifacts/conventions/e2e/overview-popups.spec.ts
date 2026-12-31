import { expect, test, type Locator } from "@playwright/test";

// Une limite mesurée sur la carte elle-même tient compte des marges du tableau de bord.
async function expectInsideMap(element: Locator) {
  await expect(element).toBeVisible();
  await expect.poll(() => element.evaluate(node => {
    const frame = node.closest(".overview-regional-map")!.getBoundingClientRect();
    const box = node.getBoundingClientRect();
    return box.left >= frame.left && box.right <= frame.right &&
      box.top >= frame.top && box.bottom <= frame.bottom;
  })).toBe(true);
}

test("Allougoum conserve un détail lisible sur mobile et réinitialise le panneau", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/");
  await page.getByLabel("Nom d'utilisateur").fill("admin");
  await page.locator("#password").fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByRole("heading", { name: "Synthèse des conventions" })).toBeVisible();
  const geo = await (await page.request.get("/api/overview/geography")).json();
  const index = geo.features.findIndex((f: { properties: { name: string } }) => f.properties.name === "Allougoum");
  expect(index).toBeGreaterThanOrEqual(0);
  const { code } = geo.features[index].properties;
  let nombreTransversales: number | undefined = 10;
  await page.route(/\/api\/overview(\?|$)/, async route => {
    const response = await route.fetch();
    const data = await response.json();
    data.communes = [{ code, nombreConventions: 12, nombreTransversales }];
    await route.fulfill({ response, json: data });
  });

  const map = page.locator(".overview-regional-map");
  const popup = map.locator(".leaflet-popup");
  const area = map.locator(".leaflet-overlay-pane path.leaflet-interactive").nth(index);
  const tooltip = map.locator(".overview-territory-tooltip:visible");
  async function openArea() {
    await page.goto("/overview");
    await map.evaluate(el => el.scrollIntoView({ block: "center" }));
    await expect(area).toBeVisible();
    // Le centre du rectangle englobant peut tomber hors du polygone.
    const point = await area.evaluate(el => {
      const rect = el.getBoundingClientRect();
      for (let x = 5; x < 15; x++) for (let y = 5; y < 15; y++) {
        const px = rect.x + rect.width * x / 20;
        const py = rect.y + rect.height * y / 20;
        if (document.elementFromPoint(px, py) === el) return { x: px, y: py };
      }
      throw new Error("Aucun point visible dans la commune");
    });
    await page.mouse.move(point.x, point.y);
    await expect(tooltip).toContainText("12 conventions");
    await expectInsideMap(tooltip);
    await page.mouse.click(point.x, point.y);
    await expectInsideMap(popup);
    await expect(tooltip).toHaveCount(0);
  }

  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await openArea();
    await expect(popup.locator("dd")).toHaveText(["2", "10"]);
    await popup.locator(".leaflet-popup-close-button").click();
  }
  await expect(page.getByTestId("tab-geolocalisation")).toHaveCount(0);
  await page.getByTestId("tab-couverture").click();
  await map.locator('path.leaflet-interactive[stroke="#fff"]').click();
  await expectInsideMap(popup);
  await expect(popup.locator("dd")).toHaveText(["2", "10"]);
  await popup.getByText("Voir les conventions").click();
  const panel = page.getByTestId("panel-conventions").locator("h3");
  await expect(panel).toHaveText("Allougoum");
  await page.getByTestId("tab-repartition").click();
  await expect(panel).toHaveText("Conventions de la sélection");
  await openArea();
  await popup.getByText("Voir les conventions").click();
  await expect(panel).toHaveText("Allougoum");
  await page.getByTestId("button-level-province").click();
  await expect(panel).toHaveText("Conventions de la sélection");
  for (nombreTransversales of [14, undefined]) {
    await openArea();
    await expect(popup).toContainText("Répartition indisponible");
    await expect(popup.locator("dd")).toHaveCount(0);
  }
});
