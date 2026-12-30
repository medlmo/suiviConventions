import { useEffect, useMemo, useState } from "react";
import { CircleMarker, GeoJSON, MapContainer, Pane, Popup, Tooltip, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { OverviewGeography, OverviewGeoFeature } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { buildRegionBoundaries } from "./region-boundaries";
import { formatProvincePrefectureName } from "@/lib/territory-display";
import { MapOverlays } from "./map-overlays";
import "./overview-map.css";

export type MapMode = "repartition" | "couverture" | "geolocalisation";
export type Territory = { kind: "commune" | "province"; code: string; name: string };

const SOUSS_MASSA: L.LatLngBoundsExpression = [[28.31106, -10.010087], [31.166586, -6.353651]];
export const SCALE = ["#f3e7d3", "#e7c48f", "#d39a4f", "#b8732a", "#7f4b17"];
const NONE = "#e9ecef";
const COVERED = "hsl(215 60% 35%)";

function cadreRegion(map: L.Map) {
  const compact = map.getSize().x < 500;
  return {
    paddingTopLeft: L.point(compact ? 74 : 86, 8),
    paddingBottomRight: L.point(compact ? 8 : 36, 8),
  };
}

const prefectures: Record<string, L.LatLngTuple> = {
  "09001": [30.640964, -9.890557],
  "09273": [30.321, -9.619978],
};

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
    if (b.isValid()) map.fitBounds(b, features.length === allFeatures.length ? { ...cadreRegion(map), animate: false } : { padding: [8, 8] });
  }, [features, map]);
  useEffect(() => {
    if (resetView === 0) return;
    const bounds = L.geoJSON({ type: "FeatureCollection", features: allFeatures } as never).getBounds();
    if (bounds.isValid()) map.fitBounds(bounds, cadreRegion(map));
  }, [resetView, allFeatures, map]);
  return null;
}

function RegionViewport({ geography }: { geography: OverviewGeography }) {
  const map = useMap();
  useEffect(() => {
    const bounds = L.geoJSON(geography as never).getBounds();
    if (!bounds.isValid()) return;
    let initial = true;
    const constrain = () => {
      const regionalView = !initial &&
        map.getZoom() <= map.getMinZoom() + 0.01 &&
        map.getBounds().contains(bounds);
      initial = false;
      map.setMaxBounds(null);
      map.invalidateSize({ pan: false });
      const frame = cadreRegion(map);
      const { paddingTopLeft: start, paddingBottomRight: end } = frame;
      map.setMinZoom(0);
      const zoom = map.getBoundsZoom(bounds, false, start.add(end));
      const zone = bounds.pad(0.12);
      const corner = map.project(zone.getNorthWest(), zoom).subtract([start.x - end.x, 0]);
      if (regionalView) map.fitBounds(bounds, { ...frame, animate: false });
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

  const compact = map.getSize().x < 500;
  const fontSize = compact ? 9 : 11;
  const lineSpacing = fontSize + 2;
  const agadir = map.latLngToContainerPoint(prefectures["09001"]);
  const inezgane = map.latLngToContainerPoint(prefectures["09273"]);
  const offset = Math.max(0, 2 * lineSpacing + 5 - (inezgane.y - agadir.y)) / 2;

  const origin = map.containerPointToLayerPoint([0, 0]);
  const dimensions = map.getSize();
  return <svg style={{
    position: "absolute",
    left: origin.x,
    top: origin.y,
    width: dimensions.x,
    height: dimensions.y,
    pointerEvents: "none",
  }}>
    {labels.map(province => {
      const boundary = prefectures[province.code];
      const position = map.latLngToContainerPoint(
        boundary ?? [province.center[1], province.center[0]],
      );
      const westEdge = map.latLngToContainerPoint([30, -10.010087]).x;
      const mobileRegionalView = compact && map.getZoom() <= map.getMinZoom() + 0.01;
      const x = boundary
        ? (mobileRegionalView ? westEdge - 6 : position.x - (compact ? 6 : 10))
        : position.x;
      const y = position.y
        + (province.code === "09001" ? -offset : province.code === "09273" ? offset : 0);
      const name = formatProvincePrefectureName(province.name);
      const firstSpace = name.indexOf(" ");
      const lines = firstSpace < 0 ? [name] : [name.slice(0, firstSpace), name.slice(firstSpace + 1)];

      return <text
        key={province.code}
        textAnchor={boundary ? "end" : "middle"}
        fontSize={fontSize}
        fontWeight={700}
        fill="#16324c"
        style={{ textShadow: boundary ? "none" : "0 0 3px white, 0 0 2px white" }}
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
      </text>;
    })}
  </svg>;
}

type Props = {
  geography: OverviewGeography;
  mode: MapMode;
  level: "commune" | "province";
  communeCounts: Map<string, number>;
  transversalCounts: Map<string, number>;
  provinceCounts: Map<string, number>;
  focus: OverviewGeoFeature[];
  onBrowse: (t: Territory) => void;
};

export default function OverviewMap({ geography, mode, level, communeCounts, transversalCounts, provinceCounts, focus, onBrowse }: Props) {
  const [resetView, setResetView] = useState(0);
  const [popup, setPopup] = useState<{ t: Territory; count: number; at: L.LatLng } | null>(null);
  const boundaries = useMemo(() => buildRegionBoundaries(geography.features), [geography.features]);
  const byProvince = level === "province" && mode === "repartition";
  const max = useMemo(() => Math.max(0, ...(byProvince ? provinceCounts : communeCounts).values()), [byProvince, provinceCounts, communeCounts]);
  const styleKey = `${mode}|${level}|${max}|${entriesKey(communeCounts)}|${entriesKey(transversalCounts)}|${entriesKey(provinceCounts)}`;
  useEffect(() => { setPopup(null); }, [styleKey, focus]);

  function communeCountsByScope(code: string, total: number) {
    const transversal = transversalCounts.get(code);
    const count = transversal === undefined && total === 0 ? 0 : transversal;
    if (count === undefined || !Number.isSafeInteger(count) || !Number.isSafeInteger(total) ||
        count < 0 || count > total) return null;
    return { targeted: total - count, count };
  }

  function communeBreakdown(code: string, total: number) {
    const scope = communeCountsByScope(code, total);
    if (!scope) return "Répartition indisponible";
    const { targeted, count } = scope;
    return `${targeted} ciblée${targeted > 1 ? "s" : ""} · ${count} transversale${count > 1 ? "s" : ""}`;
  }

  function popupBreakdown(code: string, total: number) {
    const scope = communeCountsByScope(code, total);
    if (!scope) return <div className="text-xs text-muted-foreground">Répartition indisponible</div>;
    const { targeted, count } = scope;
    return (
      <dl className="space-y-1 border-t pt-2 pb-2 text-sm tabular-nums">
        <div className="flex justify-between gap-4">
          <dt>Ciblées</dt><dd className="font-semibold">{targeted.toLocaleString("fr-FR")}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt>Transversales</dt><dd className="font-semibold">{count.toLocaleString("fr-FR")}</dd>
        </div>
      </dl>
    );
  }

  const style = (f?: GeoJSON.Feature) => {
    const p = (f as unknown as OverviewGeoFeature).properties;
    const c = byProvince ? provinceCounts.get(p.provinceCode) ?? 0 : communeCounts.get(p.code) ?? 0;
    const fill = mode === "couverture" ? (c > 0 ? COVERED : NONE) : mode === "geolocalisation" ? "#f4f1ea" : colorFor(c, max);
    return { color: byProvince ? fill : "#ffffff", weight: byProvince ? 0.3 : 0.6, fillColor: fill, fillOpacity: mode === "geolocalisation" ? 0.65 : 0.95 };
  };

  return (
    <div className="relative h-full w-full">
      <MapContainer trackResize={false} bounds={SOUSS_MASSA} className="overview-regional-map h-full w-full rounded-lg z-0" scrollWheelZoom={false} zoomSnap={0.25} maxZoom={14} maxBoundsViscosity={1}>
        <MapOverlays />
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
            const breakdown = byProvince ? null : communeBreakdown(p.code, count);
            if (breakdown) {
              const detail = document.createElement("div");
              detail.textContent = breakdown;
              tooltip.append(detail);
            }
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
              <Tooltip direction="top" className="overview-territory-tooltip">
                <strong>{f.properties.name}</strong>
                <div>{c.toLocaleString("fr-FR")} convention{c > 1 ? "s" : ""}</div>
                <div>{communeBreakdown(f.properties.code, c)}</div>
              </Tooltip>
              <Popup autoPan={false}>
                <div className="text-sm space-y-2 w-44 max-w-full">
                  <div className="font-semibold">{f.properties.name}</div>
                  <div className="text-xs text-muted-foreground">Point approximatif : centre de la commune</div>
                  <div>{c} convention{c > 1 ? "s" : ""}</div>
                  {popupBreakdown(f.properties.code, c)}
                  <Button size="sm" className="w-full mt-1" onClick={() => onBrowse({ kind: "commune", code: f.properties.code, name: f.properties.name })}>Voir les conventions</Button>
                </div>
              </Popup>
            </CircleMarker>
          );
        })}
        {popup && (
          <Popup autoPan={false} position={popup.at} eventHandlers={{ remove: () => setPopup(null) }}>
            <div className="text-sm space-y-2 w-44 max-w-full">
              <div className="font-semibold">{popup.t.kind === "province" ? formatProvincePrefectureName(popup.t.name) : popup.t.name}</div>
              <div className="text-xs text-muted-foreground">{popup.t.kind === "province" ? "Préfecture / Province" : "Commune"}</div>
              <div>{popup.count > 0 ? `${popup.count} convention${popup.count > 1 ? "s" : ""}` : "Aucune convention dans la sélection"}</div>
              {popup.t.kind === "commune" && popupBreakdown(popup.t.code, popup.count)}
              {popup.count > 0 && <Button size="sm" className="w-full mt-1" onClick={() => onBrowse(popup.t)}>Voir les conventions</Button>}
            </div>
          </Popup>
        )}
        <FitBounds features={focus} allFeatures={geography.features} resetView={resetView} />
        <RegionViewport geography={geography} />
      </MapContainer>
      <div className="absolute right-2 top-2 z-[500] [.overview-regional-map:has(.leaflet-popup)+&]:invisible">
        <Button size="sm" variant="outline" className="h-8 bg-card text-xs shadow-sm"
          onClick={() => setResetView(value => value + 1)}>
          Recentrer la région
        </Button>
      </div>
    </div>
  );
}
