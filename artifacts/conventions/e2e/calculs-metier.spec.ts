import { expect, test } from "@playwright/test";
import { calculTaux, totalVerse, versApiVersements } from "../src/lib/situation-versements";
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
