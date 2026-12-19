import { test, expect } from "@playwright/test";

test("le suivi affiche les étapes du dépôt et sépare les sessions des incidents", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Nom d'utilisateur").fill("admin");
  await page.locator("#password").fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByRole("heading", { name: "Synthèse des conventions" })).toBeVisible();

  // PDF de test incomplet. Le refus intervient avant tout appel au stockage externe.
  const data = Buffer.from("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n");
  const name = "mesure.pdf";
  const contentType = "application/pdf";
  const headers = { origin: new URL(page.url()).origin };
  const reservation = await page.request.post("/api/storage/uploads/request-url", {
    headers, data: { name, size: data.length, contentType },
  });
  expect(reservation.status()).toBe(200);
  const { objectPath, uploadURL } = await reservation.json();
  const transfer = await page.request.put(uploadURL, { headers: { ...headers, "content-type": contentType }, data });
  expect(transfer.status()).toBe(204);
  const completion = await page.request.post("/api/storage/uploads/complete", { headers, data: { name, objectPath } });
  expect(completion.status()).toBe(423);
  await page.goto("/admin/operations");
  for (const step of ["upload_transfer", "validation_wait", "structure_check", "upload_total"]) {
    await expect(page.getByTestId("document-storage-" + step)).toBeVisible();
  }
  const journal = page.getByTestId("operational-error-journal");
  const select = journal.getByRole("combobox");
  await expect(select).toHaveText("Incidents hors sessions");
  await expect(journal).toContainText("PDF_TRAILER_INVALID");
  await expect(journal).not.toContainText("/auth/me");
  await select.click();
  await page.getByRole("option", { name: "Session inactive" }).click();
  await expect(journal).toContainText("/auth/me");
  await expect(journal).not.toContainText("PDF_TRAILER_INVALID");
  await select.click();
  await page.getByRole("option", { name: "Document refusé" }).click();
  await expect(journal).toContainText("PDF_TRAILER_INVALID");
  await expect(journal).not.toContainText("/auth/me");
});
