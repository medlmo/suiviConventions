/**
 * Rebuild the local Souss-Massa GeoJSON from a pinned public OSM/HCP crosswalk.
 * No business data is fetched. Run: node scripts/src/import-overview-geography.mjs
 * Geometry and derived centres remain licensed under ODbL 1.0.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const revision = "4ec363333fea43e712820e20f59532bac5df0b07";
const source = `https://raw.githubusercontent.com/zkousama/morocco-communes/${revision}/data/v1`;
async function download(file) {
  const response = await fetch(`${source}/${file}`, { signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
  return response.text();
}
const [raw, provincesRaw, license] = await Promise.all([
  download("geometry/09.topojson"), download("attributes/provinces.json"), download("geometry/LICENSE"),
]);
const topology = JSON.parse(raw);
const provinces = new Map(JSON.parse(provincesRaw).map(p => [p.codeDigits, p.name.fr]));
const { scale, translate } = topology.transform;
const decoded = topology.arcs.map(arc => {
  let x = 0, y = 0;
  return arc.map(([dx, dy]) => {
    x += dx; y += dy;
    return [+(x * scale[0] + translate[0]).toFixed(6), +(y * scale[1] + translate[1]).toFixed(6)];
  });
});
function ring(indices) {
  return indices.flatMap((index, i) => {
    const points = index < 0 ? [...decoded[~index]].reverse() : decoded[index];
    return i ? points.slice(1) : points;
  });
}
function polygon(arcs) { return arcs.map(ring); }
function centroid(geometry) {
  const rings = geometry.type === "Polygon" ? [geometry.coordinates[0]] : geometry.coordinates.map(p => p[0]);
  let largestArea = -1, center;
  for (const points of rings) {
    let twiceArea = 0, x = 0, y = 0;
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1], cross = a[0] * b[1] - b[0] * a[1];
      twiceArea += cross; x += (a[0] + b[0]) * cross; y += (a[1] + b[1]) * cross;
    }
    if (Math.abs(twiceArea) > largestArea && twiceArea !== 0) {
      largestArea = Math.abs(twiceArea);
      center = [+(x / (3 * twiceArea)).toFixed(6), +(y / (3 * twiceArea)).toFixed(6)];
    }
  }
  if (!center || !center.every(Number.isFinite)) throw new Error("Invalid centroid");
  return center;
}
const features = topology.objects.communes.geometries.map(item => {
  if (!["Polygon", "MultiPolygon"].includes(item.type)) throw new Error("Unsupported geometry");
  const geometry = {
    type: item.type,
    coordinates: item.type === "Polygon" ? polygon(item.arcs) : item.arcs.map(polygon),
  };
  const provinceCode = item.properties.code.slice(0, 5);
  const provinceName = provinces.get(provinceCode);
  if (!provinceName) throw new Error(`Unknown province: ${provinceCode}`);
  return {
    type: "Feature",
    properties: { ...item.properties, provinceCode, provinceName, center: centroid(geometry) },
    geometry,
  };
}).sort((a, b) => a.properties.code.localeCompare(b.properties.code));
if (features.length !== 175 || new Set(features.map(f => f.properties.code)).size !== 175) {
  throw new Error("Expected 175 distinct communes; review source changes before importing.");
}
const output = {
  type: "FeatureCollection",
  attribution: "© OpenStreetMap contributors — limites OSM rapprochées des codes HCP RGPH 2024 par morocco-communes",
  source: `https://github.com/zkousama/morocco-communes/tree/${revision}/data/v1/geometry`,
  license: "https://opendatacommons.org/licenses/odbl/1-0/",
  features,
};
const directory = new URL("../../artifacts/api-server/src/data/", import.meta.url);
await mkdir(directory, { recursive: true });
await writeFile(new URL("souss-massa.geojson.json", directory), JSON.stringify(output) + "\n");
await writeFile(new URL("souss-massa-LICENSE.txt", directory), license);
await writeFile(new URL("souss-massa-source.json", directory), JSON.stringify({
  revision, source: `${source}/geometry/09.topojson`,
  sha256: createHash("sha256").update(raw).digest("hex"),
  transformation: "TopoJSON to GeoJSON; 6-decimal coordinates; planar centroid of largest outer ring. No invented boundaries.",
}, null, 2) + "\n");
console.info(`Imported ${features.length} communes in ${new Set(features.map(f => f.properties.provinceCode)).size} provinces/prefectures.`);
