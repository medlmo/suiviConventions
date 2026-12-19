import test from "node:test";
import assert from "node:assert/strict";
import {
  isValidAmount, toBigCents, totalPaid, paymentRate, doesContributionExceedBudget,
  PARTENAIRE_REGION, getDisplayPartnerName,
} from "../../../../lib/convention-domain/src/finances.ts";
import { isCalendarDate, isProgressRate, supportsPhysicalProgress } from "../../../../lib/convention-domain/src/suivi.ts";
import { getPaymentSituationValidationError, getPaymentSituationChangeError } from "./situation-versements.ts";

test("MAD : les valeurs absentes, non numériques ou hors limite ne deviennent pas zéro", () => {
  for (const value of [null, "", "1", false, NaN, Infinity, -1, 1.001, 10000000000000]) {
    assert.equal(isValidAmount(value), false);
  }
  assert.equal(isValidAmount(0), true);
  assert.equal(isValidAmount(9999999999999.99), true);
  assert.equal(toBigCents(9999999999999.99) * 301n, 300999999999999699n);
});

test("budget absent, égalité et dépassement de la contribution régionale", () => {
  assert.equal(doesContributionExceedBudget(null, 10), false);
  assert.equal(doesContributionExceedBudget(10, null), false);
  assert.equal(doesContributionExceedBudget("10.00", 10), false);
  assert.equal(doesContributionExceedBudget(10, 10.01), true);
});

test("plusieurs tranches d’un partenaire dans la même année, contrôle du total et du doublon", () => {
  const tranches = [{ montant: 0.1 }, { montant: 0.2 }];
  const montantVerse = totalPaid(tranches, item => item.montant);
  assert.equal(montantVerse, 0.3);
  const row = { annee: 2024, partenaire: PARTENAIRE_REGION, tranches, montantVerse };
  assert.equal(getPaymentSituationValidationError([row]), null);
  assert.ok(getPaymentSituationValidationError([{ ...row, montantVerse: 0.31 }]));
  const alias = "Région Souss-Massa";
  assert.equal(getDisplayPartnerName(alias), PARTENAIRE_REGION);
  assert.ok(getPaymentSituationChangeError([row, { ...row, partenaire: alias }], [], []));
  assert.equal(paymentRate(30, 20), 150);
  assert.equal(paymentRate(30n, 20n), 150);
});

test("calendrier, éligibilité et bornes de l’avancement physique", () => {
  assert.equal(isCalendarDate("2024-02-29"), true);
  assert.equal(isCalendarDate("2023-02-29"), false);
  assert.equal(isCalendarDate("2024-04-31"), false);
  assert.equal(supportsPhysicalProgress(" Prestations "), true);
  assert.equal(supportsPhysicalProgress("Subvention"), false);
  for (const rate of [0, 33.33, 100]) assert.equal(isProgressRate(rate), true);
  for (const rate of [-1, 33.333, 101, "50"]) assert.equal(isProgressRate(rate), false);
});
