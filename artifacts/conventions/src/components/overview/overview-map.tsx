import { useEffect, useMemo, useState } from "react";
import { CircleMarker, GeoJSON, MapContainer, Popup, TileLayer, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { OverviewGeography, OverviewGeoFeature } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";

export type MapMode = "repartition" | "couverture" | "geolocalisation";
export type Territory = { kind: "commune" | "province"; code: string; name: string };

const SOUSS_MASSA: L.LatLngBoundsExpression = [[28.31106, -10.010087], [31.166586, -6.353651]];
export const SCALE = ["#f3e7d3", "#e7c48f", "#d39a4f", "#b8732a", "#7f4b17"];
const NONE = "#e9ecef";
const COVERED = "hsl(215 60% 35%)";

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

function FitBounds({ features }: { features: OverviewGeoFeature[] }) {
  const map = useMap();
  useEffect(() => {
    if (!features.length) { map.fitBounds(SOUSS_MASSA); return; }
    const b = L.geoJSON({ type: "FeatureCollection", features } as never).getBounds();
    if (b.isValid()) map.fitBounds(b, { padding: [16, 16] });
  }, [features, map]);
  return null;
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
  const [tileError, setTileError] = useState(false);
  const [popup, setPopup] = useState<{ t: Territory; count: number; at: L.LatLng } | null>(null);
  const byProvince = level === "province" && mode === "repartition";
  const max = useMemo(() => Math.max(0, ...(byProvince ? provinceCounts : communeCounts).values()), [byProvince, provinceCounts, communeCounts]);
  const styleKey = `${mode}|${level}|${max}|${entriesKey(communeCounts)}|${entriesKey(provinceCounts)}`;
  useEffect(() => { setPopup(null); }, [styleKey, focus]);

  const style = (f?: GeoJSON.Feature) => {
    const p = (f as unknown as OverviewGeoFeature).properties;
    const c = byProvince ? provinceCounts.get(p.provinceCode) ?? 0 : communeCounts.get(p.code) ?? 0;
    const fill = mode === "couverture" ? (c > 0 ? COVERED : NONE) : mode === "geolocalisation" ? "#f4f1ea" : colorFor(c, max);
    return { color: byProvince ? fill : "#ffffff", weight: byProvince ? 0.3 : 0.7, fillColor: fill, fillOpacity: mode === "geolocalisation" ? 0.4 : 0.85 };
  };

  return (
    <div className="relative h-full w-full">
      <MapContainer bounds={SOUSS_MASSA} className="h-full w-full rounded-lg z-0" scrollWheelZoom={false}>
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors'
          referrerPolicy="strict-origin-when-cross-origin"
          maxZoom={19}
          eventHandlers={{ tileerror: () => setTileError(true), tileload: () => setTileError(false) }}
        />
        <GeoJSON
          key={styleKey}
          data={{ type: "FeatureCollection", features: geography.features } as never}
          style={style}
          onEachFeature={(f, layer) => {
            const p = (f as unknown as OverviewGeoFeature).properties;
            layer.on("click", (e: L.LeafletMouseEvent) => {
              const t: Territory = byProvince ? { kind: "province", code: p.provinceCode, name: p.provinceName } : { kind: "commune", code: p.code, name: p.name };
              const count = byProvince ? provinceCounts.get(p.provinceCode) ?? 0 : communeCounts.get(p.code) ?? 0;
              setPopup({ t, count, at: e.latlng });
            });
          }}
        />
        {mode === "geolocalisation" && geography.features.map((f) => {
          const c = communeCounts.get(f.properties.code) ?? 0;
          if (c <= 0 || f.properties.center.length < 2) return null;
          const [lng, lat] = f.properties.center;
          return (
            <CircleMarker key={f.properties.code} center={[lat, lng]} radius={Math.min(16, 5 + Math.sqrt(c) * 2)} pathOptions={{ color: "#fff", weight: 1.5, fillColor: "hsl(30 70% 45%)", fillOpacity: 0.95 }}>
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
              <p className="font-semibold">{popup.t.name}</p>
              <p className="text-xs text-muted-foreground">{popup.t.kind === "province" ? "Province / Préfecture" : "Commune"}</p>
              <p>{popup.count > 0 ? `${popup.count} convention${popup.count > 1 ? "s" : ""}` : "Aucune convention dans la sélection"}</p>
              {popup.count > 0 && <Button size="sm" className="w-full mt-1" onClick={() => onBrowse(popup.t)}>Voir les conventions</Button>}
            </div>
          </Popup>
        )}
        <FitBounds features={focus} />
      </MapContainer>
      {tileError && (
        <div role="status" className="absolute top-2 left-1/2 -translate-x-1/2 z-[500] rounded-md border bg-card px-3 py-1.5 text-xs shadow">
          Fond de carte indisponible. Les contours locaux restent consultables.
        </div>
      )}
    </div>
  );
}
