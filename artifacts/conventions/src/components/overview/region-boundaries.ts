import type { OverviewGeoFeature } from "@workspace/api-client-react";

type Edge = { points: GeoJSON.Position[]; occurrences: number; provinces: Set<string> };

/**
 * The source GeoJSON is decoded from shared TopoJSON arcs. Identical segment
 * endpoints therefore match exactly; remove commune-internal edges instead of
 * approximating province boundaries with bounding boxes or convex hulls.
 */
export function buildRegionBoundaries(features: OverviewGeoFeature[]) {
  const edges = new Map<string, Edge>();
  const provinces = new Map<string, {
    code: string; name: string; centers: number[][];
    west: number; east: number; south: number; north: number;
  }>();
  for (const { properties: p, geometry } of features) {
    let province = provinces.get(p.provinceCode);
    if (!province) {
      province = { code: p.provinceCode, name: p.provinceName, centers: [],
        west: Infinity, east: -Infinity, south: Infinity, north: -Infinity };
      provinces.set(p.provinceCode, province);
    }
    province.centers.push(p.center);
    const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
    for (const polygon of polygons) {
      for (const ring of polygon) {
        for (let i = 0; i < ring.length - 1; i++) {
          const a = ring[i], b = ring[i + 1];
          province.west = Math.min(province.west, a[0]);
          province.east = Math.max(province.east, a[0]);
          province.south = Math.min(province.south, a[1]);
          province.north = Math.max(province.north, a[1]);
          const ka = a.join(","), kb = b.join(",");
          if (ka === kb) continue;
          const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
          const edge = edges.get(key);
          if (edge) { edge.occurrences++; edge.provinces.add(p.provinceCode); }
          else edges.set(key, { points: [a, b], occurrences: 1, provinces: new Set([p.provinceCode]) });
        }
      }
    }
  }
  const line = (coordinates: GeoJSON.Position[][]): GeoJSON.Feature<GeoJSON.MultiLineString> => ({
    type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates },
  });
  return {
    region: line([...edges.values()].filter(e => e.occurrences === 1).map(e => e.points)),
    provinces: line([...edges.values()].filter(e => e.provinces.size > 1).map(e => e.points)),
    labels: [...provinces.values()].map(p => {
      const x = (p.west + p.east) / 2, y = (p.south + p.north) / 2;
      // Anchor a name at the closest existing commune centre, not outside the
      // territory on the midpoint of a concave province's bounding box.
      const center = p.centers.reduce((best, c) =>
        (c[0] - x) ** 2 + (c[1] - y) ** 2 < (best[0] - x) ** 2 + (best[1] - y) ** 2 ? c : best);
      return { code: p.code, name: p.name, center };
    }),
  };
}
