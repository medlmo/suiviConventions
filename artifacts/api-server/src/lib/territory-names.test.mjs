import test from "node:test";
import assert from "node:assert/strict";
import geography from "../data/souss-massa.geojson.json" with { type: "json" };
import { hasCompleteHcpCommuneCoverage, ajouterRattachementsHcp } from "./hcp-territories.ts";

const groups = Map.groupBy(geography.features, feature => feature.properties.provinceName);
for (const [province, features] of groups) {
  test("couverture HCP et carte concordantes pour " + province, () => {
    const communes = features.map(f => "Commune de " + f.properties.name);
    assert.equal(hasCompleteHcpCommuneCoverage(province, communes), true);
    assert.equal(hasCompleteHcpCommuneCoverage(province, [...communes.slice(1), communes[1]]), false);
  });
}

test("les variantes ne remplacent pas une commune absente ni un parent explicite", () => {
  const names = groups.get("Tata").map(f => f.properties.name);
  assert.equal(hasCompleteHcpCommuneCoverage("Tata", names.map(n => n === "Tagmout" ? "Tagmoute" : n)), true);
  assert.equal(hasCompleteHcpCommuneCoverage("Tata", [...names.filter(n => n !== "Allougoum"), "Tagmoute"]), false);
  const rows = [{ id: 1, nom: "Province de Tata", provincePrefectureId: null },
    { id: 2, nom: "Commune de Tagmout", provincePrefectureId: 3 }];
  assert.equal(ajouterRattachementsHcp(rows)[1].provincePrefectureId, 3);
});
