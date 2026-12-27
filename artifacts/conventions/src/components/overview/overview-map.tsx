import { useEffect, useMemo, useState } from "react";
import { CircleMarker, GeoJSON, MapContainer, Pane, Popup, Tooltip, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { OverviewGeography, OverviewGeoFeature } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { buildRegionBoundaries } from "./region-boundaries";
import { formatProvincePrefectureName } from "@/lib/territory-display";
import "./overview-map.css";

export type MapMode = "repartition" | "couverture" | "geolocalisation";
export type Territory = { kind: "commune" | "province"; code: string; name: string };

const SOUSS_MASSA: L.LatLngBoundsExpression = [[28.31106, -10.010087], [31.166586, -6.353651]];
export const SCALE = ["#f3e7d3", "#e7c48f", "#d39a4f", "#b8732a", "#7f4b17"];
const NONE = "#e9ecef";
const COVERED = "hsl(215 60% 35%)";

const cadre: L.FitBoundsOptions = {
  paddingTopLeft: [86, 8],
  paddingBottomRight: [36, 8],
};

const prefectures: Record<string, L.LatLngTuple> = {
  "09001": [30.640964, -9.890557],
  "09273": [30.321, -9.619978],
};

function provinceLabelOffset(name: string) {
  const normalized = formatProvincePrefectureName(name).toLocaleLowerCase("fr");
  if (normalized.startsWith("agadir")) return { x: -55, y: -27 };
  if (normalized.startsWith("inezgane")) return { x: -48, y: 30 };
  if (normalized.startsWith("taroud")) return { x: 42, y: -22 };
  if (normalized.startsWith("chtouka")) return { x: 38, y: 5 };
  if (normalized.startsWith("tiznit")) return { x: -15, y: 37 };
  if (normalized.startsWith("tata")) return { x: 44, y: 25 };
  return { x: 0, y: 0 };
}

export function colorFor(count: number, max: number) {
  if (count <= 0) return NONE;
  if (max <= 1) return SCALE[2];
  const idx = Math.min(SCALE.length - 1, Math.floor((count / max) * SCALE.length - 1e-9));
  return SCALE[Math.max(0, idx)];
}

export function legendBins(max: number): { color: string; label: string }[] {
  if (max <= 0) return [];
  if (max <= 1) return [{ color: SCALE[2], label: "1" }];
  const out: { color: string; label: string }[] = [];
  for (let i = 0; i < SCALE.length; i++) {
    const lo = Math.floor((i * max) / SCALE.length) + 1;
    const hi = Math.floor(((i + 1) * max) / SCALE.length);
    if (lo > hi) continue;
    out.push({ color: SCALE[i], label: lo === hi ? `${lo}` : `${lo}–${hi}` });
  }
  return out;
}

const entriesKey = (m: Map<string, number>) => [...m].sort((a, b) => a[0].localeCompare(b[0])).map(([k, v]) => `${k}:${v}`).join(",");

function FitBounds({ features, allFeatures, resetView }: {
  features: OverviewGeoFeature[]; allFeatures: OverviewGeoFeature[]; resetView: number;
}) {
  const map = useMap();
  useEffect(() => {
    if (!features.length) { map.fitBounds(SOUSS_MASSA); return; }
    const b = L.geoJSON({ type: "FeatureCollection", features } as never).getBounds();
    if (b.isValid()) map.fitBounds(b, features.length === allFeatures.length ? cadre : { padding: [8, 8] });
  }, [features, map]);
  useEffect(() => {
    if (resetView === 0) return;
    const bounds = L.geoJSON({ type: "FeatureCollection", features: allFeatures } as never).getBounds();
    if (bounds.isValid()) map.fitBounds(bounds, cadre);
  }, [resetView, allFeatures, map]);
  return null;
}

function RegionViewport({ geography }: { geography: OverviewGeography }) {
  const map = useMap();
  useEffect(() => {
    const bounds = L.geoJSON(geography as never).getBounds();
    if (!bounds.isValid()) return;
    const constrain = () => {
      map.invalidateSize({ pan: false });
      const zoom = map.getBoundsZoom(bounds, false, L.point(122, 16));
      const zone = bounds.pad(0.12);
      const corner = map.project(zone.getNorthWest(), zoom).subtract([50, 0]);
      map.setMinZoom(zoom);
      map.setMaxBounds(zone.extend(map.unproject(corner, zoom)));
    };
    constrain();
    const observer = new ResizeObserver(constrain);
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [geography, map]);
  return null;
}

function ProvinceNames({ labels }: {
  labels: ReturnType<typeof buildRegionBoundaries>["labels"];
}) {
  const map = useMap();
  const [, redraw] = useState(0);

  useEffect(() => {
    const update = () => redraw(value => value + 1);
    map.on("move resize viewreset", update);
    update();
    return () => {
      map.off("move resize viewreset", update);
    };
  }, [map]);

  const fontSize = 12;
  const lineSpacing = fontSize + 2;
  const origin = map.containerPointToLayerPoint([0, 0]);
  const dimensions = map.getSize();
  const positionedLabels = labels.map(province => {
    const boundary = prefectures[province.code];
    const anchor = map.latLngToContainerPoint(
      boundary ?? [province.center[1], province.center[0]],
    );
    const name = formatProvincePrefectureName(province.name);
    const firstSpace = name.indexOf(" ");
    const lines = firstSpace < 0 ? [name] : [name.slice(0, firstSpace), name.slice(firstSpace + 1)];
    const offset = provinceLabelOffset(name);
    const x = anchor.x + (boundary ? -10 : 0) + offset.x;
    const y = anchor.y + offset.y;
    const halfWidth = Math.max(...lines.map(line => line.length * fontSize * 0.34));
    const halfHeight = (lines.length * lineSpacing) / 2;
    const dx = anchor.x - x;
    const dy = anchor.y - y;
    const edgeScale = 1 / Math.max(Math.abs(dx) / halfWidth, Math.abs(dy) / halfHeight, 1);

    return {
      province,
      anchor,
      x,
      y,
      lines,
      connector: {
        x: x + dx * edgeScale,
        y: y + dy * edgeScale,
      },
    };
  });

  return <svg style={{
    position: "absolute",
    left: origin.x,
    top: origin.y,
    width: dimensions.x,
    height: dimensions.y,
    pointerEvents: "none",
  }}>
    {positionedLabels.map(({ province, anchor, x, y, lines, connector }) => (
      <g key={province.code}>
        <line
          x1={anchor.x}
          y1={anchor.y}
          x2={connector.x}
          y2={connector.y}
          stroke="white"
          strokeWidth={3}
        />
        <line
          x1={anchor.x}
          y1={anchor.y}
          x2={connector.x}
          y2={connector.y}
          stroke="#16324c"
          strokeWidth={0.8}
          opacity={0.7}
        />
        <text
          textAnchor="middle"
          fontSize={fontSize}
          fontWeight={700}
          fill="#16324c"
          style={{ textShadow: "0 0 3px white, 0 0 2px white" }}
        >
          {lines.map((line, index) => (
            <tspan
              key={index}
              x={x}
              y={y + 4 + (index - (lines.length - 1) / 2) * lineSpacing}
            >
              {line}
            </tspan>
          ))}
        </text>
      </g>
    ))}
  </svg>;
}

type Props = {
  geography: OverviewGeography;
  mode: MapMode;
  level: "commune" | "province";
  communeCounts: Map<string, number>;
  provinceCounts: Map<string, number>;
  focus: OverviewGeoFeature[];
  onBrowse: (t: Territory) => void;
};

export default function OverviewMap({ geography, mode, level, communeCounts, provinceCounts, focus, onBrowse }: Props) {
  const [resetView, setResetView] = useState(0);
  const [popup, setPopup] = useState<{ t: Territory; count: number; at: L.LatLng } | null>(null);
  const boundaries = useMemo(() => buildRegionBoundaries(geography.features), [geography.features]);
  const byProvince = level === "province" && mode === "repartition";
  const max = useMemo(() => Math.max(0, ...(byProvince ? provinceCounts : communeCounts).values()), [byProvince, provinceCounts, communeCounts]);
  const styleKey = `${mode}|${level}|${max}|${entriesKey(communeCounts)}|${entriesKey(provinceCounts)}`;
  useEffect(() => { setPopup(null); }, [styleKey, focus]);

  const style = (f?: GeoJSON.Feature) => {
    const p = (f as unknown as OverviewGeoFeature).properties;
    const c = byProvince ? provinceCounts.get(p.provinceCode) ?? 0 : communeCounts.get(p.code) ?? 0;
    const fill = mode === "couverture" ? (c > 0 ? COVERED : NONE) : mode === "geolocalisation" ? "#f4f1ea" : colorFor(c, max);
    return { color: byProvince ? fill : "#ffffff", weight: byProvince ? 0.3 : 0.6, fillColor: fill, fillOpacity: mode === "geolocalisation" ? 0.65 : 0.95 };
  };

  return (
    <div className="relative h-full w-full">
      <MapContainer bounds={SOUSS_MASSA} className="overview-regional-map h-full w-full rounded-lg z-0" scrollWheelZoom={false} zoomSnap={0.25} maxZoom={14} maxBoundsViscosity={1}>
        <GeoJSON
          key={styleKey}
          data={{ type: "FeatureCollection", features: geography.features } as never}
          style={style}
          onEachFeature={(f, layer) => {
            const p = (f as unknown as OverviewGeoFeature).properties;
            const t: Territory = byProvince ? { kind: "province", code: p.provinceCode, name: p.provinceName } : { kind: "commune", code: p.code, name: p.name };
            const count = byProvince ? provinceCounts.get(p.provinceCode) ?? 0 : communeCounts.get(p.code) ?? 0;
            // Use text nodes: territory names are data, not trusted HTML.
            const tooltip = document.createElement("div");
            const name = document.createElement("strong");
            name.textContent = byProvince ? formatProvincePrefectureName(t.name) : t.name;
            const total = document.createElement("div");
            total.textContent = `${count.toLocaleString("fr-FR")} convention${count > 1 ? "s" : ""}`;
            tooltip.append(name, total);
            layer.bindTooltip(tooltip, { sticky: true, direction: "top", className: "overview-territory-tooltip" });
            layer.on("click", (e: L.LeafletMouseEvent) => {
              layer.closeTooltip();
              setPopup({ t, count, at: e.latlng });
            });
          }}
        />
        <Pane name="province-boundaries" style={{ zIndex: 450, pointerEvents: "none" }}>
          <GeoJSON data={boundaries.region} interactive={false}
            style={{ color: "#ffffff", weight: 5, opacity: 1 }} />
          <GeoJSON data={boundaries.region} interactive={false}
            style={{ color: "#243d55", weight: 2.5, opacity: 1 }} />
          <GeoJSON data={boundaries.provinces} interactive={false}
            style={{ color: "#ffffff", weight: 4.5, opacity: 1 }} />
          <GeoJSON data={boundaries.provinces} interactive={false}
            style={{ color: "#243d55", weight: 1.8, opacity: 1 }} />
        </Pane>
        <Pane name="noms-territoires" style={{ zIndex: 460, pointerEvents: "none" }}>
          <ProvinceNames labels={boundaries.labels} />
        </Pane>
        {mode === "geolocalisation" && geography.features.map((f) => {
          const c = communeCounts.get(f.properties.code) ?? 0;
          if (c <= 0 || f.properties.center.length < 2) return null;
          const [lng, lat] = f.properties.center;
          return (
            <CircleMarker key={f.properties.code} center={[lat, lng]} radius={Math.min(16, 5 + Math.sqrt(c) * 2)} pathOptions={{ color: "#fff", weight: 1.5, fillColor: "hsl(30 70% 45%)", fillOpacity: 0.95 }}>
              <Tooltip direction="top">
                <strong>{f.properties.name}</strong>
                <div>{c.toLocaleString("fr-FR")} convention{c > 1 ? "s" : ""}</div>
              </Tooltip>
              <Popup>
                <div className="text-sm space-y-1 min-w-44">
                  <p className="font-semibold">{f.properties.name}</p>
                  <p className="text-xs text-muted-foreground">Point approximatif : centre de la commune</p>
                  <p>{c} convention{c > 1 ? "s" : ""}</p>
                  <Button size="sm" className="w-full mt-1" onClick={() => onBrowse({ kind: "commune", code: f.properties.code, name: f.properties.name })}>Voir les conventions</Button>
                </div>
              </Popup>
            </CircleMarker>
          );
        })}
        {popup && (
          <Popup position={popup.at} eventHandlers={{ remove: () => setPopup(null) }}>
            <div className="text-sm space-y-1 min-w-44">
              <p className="font-semibold">{popup.t.kind === "province" ? formatProvincePrefectureName(popup.t.name) : popup.t.name}</p>
              <p className="text-xs text-muted-foreground">{popup.t.kind === "province" ? "Préfecture / Province" : "Commune"}</p>
              <p>{popup.count > 0 ? `${popup.count} convention${popup.count > 1 ? "s" : ""}` : "Aucune convention dans la sélection"}</p>
              {popup.count > 0 && <Button size="sm" className="w-full mt-1" onClick={() => onBrowse(popup.t)}>Voir les conventions</Button>}
            </div>
          </Popup>
        )}
        <FitBounds features={focus} allFeatures={geography.features} resetView={resetView} />
        <RegionViewport geography={geography} />
      </MapContainer>
      <div className="absolute right-2 top-2 z-[500]">
        <Button size="sm" variant="outline" className="h-8 bg-card text-xs shadow-sm"
          onClick={() => setResetView(value => value + 1)}>
          Recentrer la région
        </Button>
      </div>
    </div>
  );
}
