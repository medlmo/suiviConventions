import { expect, test } from "@playwright/test";
import { changeProvinceSelection } from "../src/lib/localisation";
import { filtresDetail } from "../src/lib/overview-filters";
import type { Territory } from "../src/components/overview/overview-map";

const tata: Territory = { kind: "province", name: "Tata", code: "09551" };

test("le détail provincial conserve les filtres compatibles", () => {
  const params = { commune: "095510101", annee: 2024, secteur: "Test" };
  expect(filtresDetail(params, tata)).toEqual({ ...params, province: tata.code });
  expect(filtresDetail({}, tata)?.commune).toBeUndefined();
  expect(filtresDetail(params, { ...tata, code: "09999" })).toBeNull();
  expect(filtresDetail(params, { kind: "commune", code: "095510102", name: "Autre" })).toBeNull();
});

const reference = {
  organisation: [],
  servicesDgs: [],
  secteurs: [],
  maitrisesOuvrage: [
    { id: 1, nom: "Tata", provincePrefectureId: null },
    { id: 2, nom: "Tiznit", provincePrefectureId: null },
    { id: 3, nom: "Akka", provincePrefectureId: 1 },
    { id: 4, nom: "Anzi", provincePrefectureId: 2 },
  ],
};

test("annuler le retrait conserve les sélections, confirmer retire les communes incompatibles", () => {
  const changes: unknown[] = [];
  const selectTiznit = (confirmRemoval: boolean) => changeProvinceSelection(
    reference,
    ["Tiznit"],
    ["Akka", "Anzi"],
    parents => changes.push(parents),
    communes => changes.push(communes),
    message => {
      expect(message).toContain("Akka");
      expect(message).not.toContain("Anzi");
      return confirmRemoval;
    },
  );

  selectTiznit(false);
  expect(changes).toEqual([]);
  selectTiznit(true);
  expect(changes).toEqual([["Anzi"], ["Tiznit"]]);
});

test("une sélection de plusieurs préfectures/provinces conserve les communes compatibles", () => {
  const onConfirm = (): never => { throw new Error("Aucun retrait ne doit être demandé"); };
  const changes: unknown[] = [];

  changeProvinceSelection(
    reference,
    ["Tata", "Tiznit"],
    ["Akka", "Anzi"],
    parents => changes.push(parents),
    communes => changes.push(communes),
    onConfirm,
  );

  expect(changes).toEqual([["Tata", "Tiznit"]]);
});
