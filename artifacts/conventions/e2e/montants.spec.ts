import { expect, test } from "@playwright/test";

test("la saisie et le collage refusent les budgets ambigus", async ({ page }) => {
  const initialTitle = `اختبار آلي ${Date.now()}`;

  await page.goto("/");
  await page.getByLabel("Nom d'utilisateur").fill("admin");
  await page.locator("#password").fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Se connecter" }).click();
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

  const budget = page.locator('input[name="enveloppeBudgetaire"]');
  const erreur = page.getByText("Montant invalide. Saisissez un seul montant", { exact: false });
  for (const texte of ["12,34,56", "12-34", "1e3", "١٢٣٤", "12 34"]) {
    await budget.fill(texte);
    await expect(budget).toHaveValue(texte);
    await expect(erreur).toBeVisible();
  }
  await budget.selectText();
  await budget.evaluate(element => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "1 000\n2 000");
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  });
  await expect(budget).toHaveValue("1 000↵2 000");
  await expect(erreur).toBeVisible();
  await page.getByRole("button", { name: "Créer la convention" }).click();
  await expect(budget).toHaveValue("1 000↵2 000");
  await budget.fill("");
  await budget.pressSequentially("1234567,89");
  await expect(budget).toHaveValue("1 234 567,89");
  await expect(erreur).toHaveCount(0);
  await page.getByRole("button", { name: "Créer la convention" }).click();
  await expect(page).toHaveURL(/\/conventions\/\d+$/);
  await page.reload();
  await expect(budget).toHaveValue("1 234 567,89");
});
