import assert from "node:assert/strict";
import test from "node:test";
import { prepareDocumentHistory } from "./document-history.ts";

const document = {
  objectPath: "/objects/documents/00000000-0000-4000-8000-000000000001",
  name: "convention.pdf",
  type: "convention",
  addedAt: "2026-11-28T12:00:00.000Z",
};

test("refuse un document valide dans le stockage mais téléversé par un autre compte", async () => {
  let storageWasChecked = false;
  const result = await prepareDocumentHistory(
    null,
    { documentsAjoutes: [{ objectPath: document.objectPath, type: "convention" }] },
    async () => {
      storageWasChecked = true;
      return {
        objectPath: document.objectPath,
        name: document.name,
        contentType: "application/pdf",
        size: 100,
        generation: "1",
      };
    },
    () => false,
  );

  assert.equal(result, null);
  assert.equal(storageWasChecked, false, "ne pas même consulter le stockage avant l’autorisation");
});

test("accepte un document valide téléversé par le compte connecté", async () => {
  const result = await prepareDocumentHistory(
    null,
    { documentsAjoutes: [{ objectPath: document.objectPath, type: "convention" }] },
    async () => ({
      objectPath: document.objectPath,
      name: document.name,
      contentType: "application/pdf",
      size: 100,
      generation: "1",
    }),
    () => true,
  );

  assert.equal(result?.length, 1);
  assert.deepEqual(
    { ...result[0], addedAt: document.addedAt },
    document,
    "l’historique doit contenir le document vérifié",
  );
  assert.ok(Number.isFinite(Date.parse(result[0].addedAt)), "la date d’ajout doit être valide");
});

test("conserve les documents déjà liés à la convention sans exiger le même téléverseur", async () => {
  let authorizationWasChecked = false;
  const result = await prepareDocumentHistory(
    {
      documents: [document],
      documentConvention: null,
      pv: null,
      datePvComite: null,
    },
    { documentsAjoutes: [{ objectPath: document.objectPath, type: "convention" }] },
    async () => {
      throw new Error("un document déjà lié ne doit pas être revalidé depuis le stockage");
    },
    () => {
      authorizationWasChecked = true;
      return false;
    },
  );

  assert.deepEqual(result, [document]);
  assert.equal(authorizationWasChecked, false);
});
