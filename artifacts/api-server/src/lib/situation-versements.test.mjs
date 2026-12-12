import assert from "node:assert/strict";
import test from "node:test";
import {
  getPaymentSituationChangeError,
  getPaymentSituationValidationError as erreurSituationVersements,
} from "./situation-versements.ts";

const ligne = (valeurs = {}) => ({
  annee: 2026,
  partenaire: "Région Souss-Massa",
  montantVerse: 0,
  tranches: [],
  ...valeurs,
});

test("une situation sans années est valide", () => {
  assert.equal(erreurSituationVersements([]), null);
});

test("un montant versé nul est valide sans date", () => {
  assert.equal(erreurSituationVersements([ligne()]), null);
});

test("les tranches datées totalisent le montant versé", () => {
  assert.equal(erreurSituationVersements([
    ligne({
      montantVerse: 25,
      tranches: [{ montant: 25, dateVersement: "2026-03-15" }],
    }),
  ]), null);

  assert.match(
    erreurSituationVersements([ligne({ montantVerse: 25 })]) ?? "",
    /total versé doit être égal à la somme des tranches/,
  );
});

test("une tranche doit avoir un montant positif", () => {
  assert.match(
    erreurSituationVersements([
      ligne({ tranches: [{ montant: 0, dateVersement: "2026-03-15" }] }),
    ]) ?? "",
    /montant de chaque tranche doit être supérieur à zéro/,
  );
});

test("les dates calendaires impossibles sont refusées", () => {
  assert.match(
    erreurSituationVersements([
      ligne({ montantVerse: 25, tranches: [{ montant: 25, dateVersement: "2026-02-30" }] }),
    ]) ?? "",
    /date réelle/,
  );
});

test("les montants annuels invalides sont refusés", () => {
  assert.match(
    erreurSituationVersements([ligne({ montantVerse: -1 })]) ?? "",
    /montant versé doit être en MAD/,
  );
});

test("les deux orthographes de la Région comptent comme un seul partenaire par année", () => {
  const regional = ligne({ partenaire: "Région Souss Massa" });
  assert.equal(getPaymentSituationChangeError([ligne()], [], []), null);
  assert.match(
    getPaymentSituationChangeError([ligne(), regional], [], []) ?? "",
    /une ligne de versement par année/,
  );
  assert.equal(getPaymentSituationChangeError([ligne(), { ...regional, annee: 2027 }], [], []), null);
});

test("un partenaire historique absent de la fiche ne peut être conservé que sans modification", () => {
  const historical = ligne({ partenaire: "Partenaire hors fiche" });
  assert.equal(getPaymentSituationChangeError([historical], [], [historical]), null);
  assert.match(
    getPaymentSituationChangeError([historical], [], []) ?? "",
    /ne figure pas parmi les partenaires/,
  );
  assert.match(
    getPaymentSituationChangeError([
      { ...historical, montantVerse: 25, tranches: [{ montant: 25 }] },
    ], [], [historical]) ?? "",
    /ne figure pas parmi les partenaires/,
  );
});

test("des doublons historiques peuvent être conservés mais pas réutilisés", () => {
  const regional = ligne({ partenaire: "Région Souss Massa" });
  const historical = { ...regional, montantVerse: 25, tranches: [{ montant: 25, dateVersement: "2026-03-15" }] };
  assert.equal(getPaymentSituationChangeError([historical, regional], [], [regional, historical]), null);
  assert.match(
    getPaymentSituationChangeError([regional, regional], [], [regional, historical]) ?? "",
    /une ligne de versement par année/,
  );
});
