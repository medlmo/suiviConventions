import { expect, test } from "@playwright/test";
import { calculTaux, totalVerse, versApiVersements, versBrouillonVersements } from "../src/lib/situation-versements";
import { parseMontant, somme } from "../src/lib/suivi-financier";
import { parseTaux } from "../src/lib/avancement-physique";

test("un montant absent reste distinct de zéro dans le montage financier", () => {
  expect(somme(["", " "])).toBeNull();
  expect(somme(["", "0"])).toBe(0n);
  expect(parseMontant("1 200,50")).toBe(1200.5);
  expect(parseMontant("12.345")).toBeNull();
});

test("deux tranches du même partenaire sont conservées dans un seul total annuel", () => {
  const ligne = {
    annee: 2024,
    partenaire: "Partenaire",
    tranches: [
      { montant: "0,10", dateVersement: "2024-02-29" },
      { montant: "0.20", dateVersement: "2024-08-01" },
    ],
  };
  expect(totalVerse(ligne)).toBe(0.3);
  expect(versApiVersements([ligne])).toEqual([{
    annee: 2024, partenaire: "Partenaire", montantVerse: 0.3,
    tranches: [
      { montant: 0.1, dateVersement: "2024-02-29" },
      { montant: 0.2, dateVersement: "2024-08-01" },
    ],
  }]);
});

test("le taux de versement peut dépasser 100 %, le taux physique reste borné", () => {
  expect(calculTaux(150, 100)).toEqual({ valeur: 150 });
  expect(calculTaux(150, null)).toHaveProperty("indisponible");
  expect(calculTaux(150, 0)).toHaveProperty("indisponible");
  expect(calculTaux(150, 0)).not.toEqual(calculTaux(150, null));
  expect(parseTaux("100,00")).toBe(100);
  expect(parseTaux("100,01")).toBeNull();
});

test("un historique sans tranches reste intact lors de l’ajout d’une année", () => {
  const historique = { annee: 2023, partenaire: "Région Souss Massa", montantVerse: 1250, tranches: [] };
  const brouillon = versBrouillonVersements([historique]);
  brouillon.push({ annee: 2024, partenaire: historique.partenaire, tranches: [{ montant: "25", dateVersement: "" }] });
  expect(versApiVersements(brouillon)[0]).toEqual(historique);
  expect(totalVerse(brouillon[0]!)).toBe(1250);
  expect(versApiVersements(brouillon)[1]?.montantVerse).toBe(25);
});

test("les saisies ambiguës ne sont ni fusionnées ni arrondies", () => {
  for (const texte of ["12,34,56", "12-34", "1e3", "١٢٣٤", "1 000\n2 000", "1\t234", "12 34", "12,345"]) {
    expect(parseMontant(texte)).toBeNull();
  }
  for (const texte of ["1 234,56", "1\u00a0234,56", "1\u202f234,56", "1234.56"]) {
    expect(parseMontant(texte)).toBe(1234.56);
  }
});
