import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { AlertTriangle, Info, MapPin, RotateCcw, X } from "lucide-react";
import {
  useGetOverview, getGetOverviewQueryKey,
  useGetOverviewGeography, getGetOverviewGeographyQueryKey,
  useGetOverviewOptions, getGetOverviewOptionsQueryKey,
  useGetOverviewConventions, getGetOverviewConventionsQueryKey,
  type GetOverviewParams, type OverviewGeoFeature,
} from "@workspace/api-client-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { legendBins, type MapMode, type Territory } from "@/components/overview/overview-map";
import { formatProvincePrefectureName } from "@/lib/territory-display";

const OverviewMap = lazy(() => import("@/components/overview/overview-map"));
const ALL = "__all";
const formatNumber = new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 0 });
const formatAmount = new Intl.NumberFormat("fr-MA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function FilterSelect({ id, label, value, onChange, options, disabled }: { id: string; label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; disabled?: boolean }) {
  return (
    <label className="space-y-1 min-w-0">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <Select value={value || ALL} onValueChange={(v) => onChange(v === ALL ? "" : v)} disabled={disabled}>
        <SelectTrigger className="h-9 bg-card" data-testid={`select-${id}`} aria-label={label}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Tous</SelectItem>
          {options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </label>
  );
}

function ConventionsPanel({ params, title, onClose }: { params: GetOverviewParams; title: string; onClose?: () => void }) {
  const [page, setPage] = useState(1);
  const p = { ...params, page };
  const q = useGetOverviewConventions(p, { query: { queryKey: getGetOverviewConventionsQueryKey(p) } });
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / q.data.pageSize)) : 1;
  return (
    <Card className="p-4" data-testid="panel-conventions">
      <div className="flex items-start justify-between gap-2 mb-3">
        <div className="min-w-0">
          <h3 className="font-semibold truncate">{title}</h3>
          <p className="text-xs text-muted-foreground">{q.data ? `${q.data.total} convention${q.data.total > 1 ? "s" : ""} accessibles` : "Chargement..."}</p>
        </div>
        {onClose && <Button variant="ghost" size="icon" onClick={onClose} aria-label="Fermer" data-testid="button-close-panel"><X className="w-4 h-4" /></Button>}
      </div>
      {q.isLoading ? <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)}</div>
        : q.isError ? <div className="text-sm text-destructive flex items-center gap-2">Liste indisponible. <Button size="sm" variant="outline" onClick={() => void q.refetch()}>Réessayer</Button></div>
        : !q.data?.conventions.length ? <p className="text-sm text-muted-foreground py-4 text-center">Aucune convention dans cette sélection.</p>
        : <ul className="divide-y">
            {q.data.conventions.map((c) => (
              <li key={c.id}>
                <Link href={`/conventions/${c.id}`} className="block py-2.5 hover:bg-accent rounded px-2 -mx-2" data-testid={`link-convention-${c.id}`}>
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-medium line-clamp-2">{c.nomConvention}</span>
                    {c.statutConvention && <Badge variant="outline" className="shrink-0 text-[10px]">{c.statutConvention}</Badge>}
                  </div>
                  {c.objetConventionFr && <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5">{c.objetConventionFr}</p>}
                </Link>
              </li>
            ))}
          </ul>}
      {pages > 1 && (
        <div className="flex items-center justify-between mt-3 text-xs">
          <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)} data-testid="button-prev-page">Précédent</Button>
          <span>Page {page} / {pages}</span>
          <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => setPage(page + 1)} data-testid="button-next-page">Suivant</Button>
        </div>
      )}
    </Card>
  );
}

export default function OverviewPage() {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = "Overview — Vue territoriale — Région Souss Massa";
    return () => { document.title = previousTitle; };
  }, []);
  const [f, setF] = useState({ province: "", commune: "", annee: "", secteur: "", statut: "" });
  const [mode, setMode] = useState<MapMode>("repartition");
  const [level, setLevel] = useState<"commune" | "province">("commune");
  const [browse, setBrowse] = useState<Territory | null>(null);

  const params: GetOverviewParams = useMemo(() => {
    const p: GetOverviewParams = {};
    if (f.province) p.province = f.province;
    if (f.commune) p.commune = f.commune;
    if (f.annee) p.annee = Number(f.annee);
    if (f.secteur) p.secteur = f.secteur;
    if (f.statut) p.statut = f.statut;
    return p;
  }, [f]);

  const overview = useGetOverview(params, { query: { queryKey: getGetOverviewQueryKey(params) } });
  const geo = useGetOverviewGeography({ query: { queryKey: getGetOverviewGeographyQueryKey(), staleTime: Infinity } });
  const options = useGetOverviewOptions({ query: { queryKey: getGetOverviewOptionsQueryKey() } });

  const features = useMemo(() => geo.data?.features ?? [], [geo.data]);
  const provinces = useMemo(() => {
    const m = new Map<string, string>();
    features.forEach((x) => m.set(x.properties.provinceCode, formatProvincePrefectureName(x.properties.provinceName)));
    return [...m].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, "fr"));
  }, [features]);
  const communes = useMemo(() => features.filter((x) => !f.province || x.properties.provinceCode === f.province)
    .map((x) => ({ value: x.properties.code, label: x.properties.name })).sort((a, b) => a.label.localeCompare(b.label, "fr")), [features, f.province]);
  const focus: OverviewGeoFeature[] = useMemo(() => features.filter((x) => f.commune ? x.properties.code === f.commune : f.province ? x.properties.provinceCode === f.province : true), [features, f.commune, f.province]);

  const communeCounts = useMemo(() => new Map((overview.data?.communes ?? []).map((c) => [c.code, c.nombreConventions])), [overview.data]);
  const transversalCounts = useMemo(() => new Map((overview.data?.communes ?? [])
    .filter((c) => c.nombreTransversales !== undefined)
    .map((c) => [c.code, c.nombreTransversales!])), [overview.data]);
  const provinceCounts = useMemo(() => new Map((overview.data?.provinces ?? []).map((c) => [c.code, c.nombreConventions])), [overview.data]);
  const legendMax = useMemo(
    () => Math.max(0, ...(level === "province" ? provinceCounts : communeCounts).values()),
    [level, provinceCounts, communeCounts],
  );

  const set = (k: keyof typeof f) => (v: string) => { setBrowse(null); setF((o) => ({ ...o, [k]: v, ...(k === "province" ? { commune: "" } : {}) })); };
  const active = Object.values(f).some(Boolean);
  const o = options.data;
  const data = overview.data;
  const updating = overview.isFetching;

  const kpis = [
    { label: "Nombre de conventions", value: data?.nombreConventions, displayFormat: "count" },
    { label: "Investissement global (MAD)", value: data?.investissementGlobal, displayFormat: "amount" },
    { label: "Contribution de la Région (MAD)", value: data?.contributionRegion, displayFormat: "amount" },
    { label: "Communes bénéficiaires", value: data?.communesBeneficiaires, displayFormat: "count" },
  ];
  const browseParams: GetOverviewParams = browse ? { ...params, ...(browse.kind === "commune" ? { commune: browse.code, province: browse.code.slice(0, 5) } : { province: browse.code, commune: undefined }) } : params;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Overview</h1>
      </div>

      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <FilterSelect id="province" label="Préfecture / Province" value={f.province} onChange={set("province")} options={provinces} disabled={!geo.data} />
          <FilterSelect id="commune" label="Commune" value={f.commune} onChange={set("commune")} options={communes} disabled={!geo.data} />
          <FilterSelect id="annee" label="Année" value={f.annee} onChange={set("annee")} options={(o?.annees ?? []).map((a) => ({ value: String(a), label: String(a) }))} disabled={!o} />
          <FilterSelect id="secteur" label="Secteur d’intervention" value={f.secteur} onChange={set("secteur")} options={(o?.secteurs ?? []).map((v) => ({ value: v, label: v }))} disabled={!o} />
          <FilterSelect id="statut" label="Statut" value={f.statut} onChange={set("statut")} options={(o?.statuts ?? []).map((v) => ({ value: v, label: v }))} disabled={!o} />
        </div>
        <p className="text-xs text-muted-foreground mt-3">Année : date de session pour les conventions en cours de visa ou de signature, date de visa pour les autres. Les conventions sans date n’apparaissent que dans « Tous ».</p>
        {(updating || options.isError || active) && (
          <div className="flex items-center justify-between mt-2">
            <span className="text-xs text-muted-foreground" aria-live="polite">{updating ? "Mise à jour des indicateurs..." : ""}
              {options.isError && <span className="text-destructive">Options de filtres indisponibles. <Button size="sm" variant="outline" className="h-7 ml-1" onClick={() => void options.refetch()} data-testid="button-retry-options">Réessayer</Button></span>}</span>
            {active && <Button size="sm" variant="ghost" onClick={() => { setBrowse(null); setF({ province: "", commune: "", annee: "", secteur: "", statut: "" }); }} data-testid="button-reset-filters"><RotateCcw className="w-3.5 h-3.5 mr-1" />Réinitialiser</Button>}
          </div>
        )}
      </Card>

      {overview.isError ? (
        <Card className="p-4 flex items-center gap-3 border-destructive/40"><AlertTriangle className="w-5 h-5 text-destructive" /><span className="text-sm flex-1">Les indicateurs n’ont pas pu être chargés.</span><Button size="sm" variant="outline" onClick={() => void overview.refetch()} data-testid="button-retry-overview">Réessayer</Button></Card>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" aria-busy={!data}>
          {kpis.map((k, i) => (
            <Card key={k.label} className="min-w-0 p-4 border-l-4" style={{ borderLeftColor: i % 2 ? "hsl(var(--secondary))" : "hsl(var(--primary))" }}>
              <p className="text-xs font-medium text-muted-foreground">{k.label}</p>
              {k.value === undefined ? <Skeleton className="h-7 w-24 mt-2" /> : <p className={`font-bold tabular-nums mt-1 whitespace-nowrap ${k.displayFormat === "amount" ? "text-sm min-[360px]:text-base sm:text-2xl" : "text-xl sm:text-2xl"}`} data-testid={`kpi-${i}`}>{(k.displayFormat === "amount" ? formatAmount : formatNumber).format(k.value)}</p>}
            </Card>
          ))}
        </div>
      )}

      {data && (data.communesSansContour > 0 || data.conventionsSansCommune > 0) && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-sm flex gap-2" role="note">
          <AlertTriangle className="w-4 h-4 mt-0.5 text-amber-600 shrink-0" />
          <div>
            {data.conventionsSansCommune > 0 && <p>{data.conventionsSansCommune} convention{data.conventionsSansCommune > 1 ? "s" : ""} sans commune renseignée : comptée{data.conventionsSansCommune > 1 ? "s" : ""} dans les totaux, absente{data.conventionsSansCommune > 1 ? "s" : ""} de la carte.</p>}
            {data.communesSansContour > 0 && <p>{data.communesSansContour} commune{data.communesSansContour > 1 ? "s" : ""} bénéficiaire{data.communesSansContour > 1 ? "s" : ""} sans contour cartographique disponible.</p>}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-4">
        <Card className="p-3 sm:p-4 space-y-3 min-w-0">
          <div className="space-y-2">
            <Tabs value={mode} onValueChange={(v) => setMode(v as MapMode)} className="w-full">
              <TabsList className="grid h-auto w-full grid-cols-3">
                <TabsTrigger value="repartition" className="min-w-0 whitespace-nowrap px-1.5 text-[11px] sm:px-3 sm:text-sm" data-testid="tab-repartition">Répartition</TabsTrigger>
                <TabsTrigger value="couverture" className="min-w-0 whitespace-nowrap px-1.5 text-[11px] sm:px-3 sm:text-sm" data-testid="tab-couverture">Couverture</TabsTrigger>
                <TabsTrigger value="geolocalisation" className="min-w-0 whitespace-nowrap px-1.5 text-[11px] sm:px-3 sm:text-sm" data-testid="tab-geolocalisation">Géolocalisation</TabsTrigger>
              </TabsList>
            </Tabs>
            {mode === "repartition" && (
              <div className="flex justify-center">
                <div className="flex rounded-md border p-0.5 text-xs" role="group" aria-label="Niveau territorial">
                  {(["commune", "province"] as const).map((l) => (
                    <button key={l} type="button" aria-pressed={level === l} onClick={() => setLevel(l)} data-testid={`button-level-${l}`}
                      className={`whitespace-nowrap px-2.5 py-1 rounded ${level === l ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>{l === "commune" ? "Communes" : "Préfectures / Provinces"}</button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {mode === "geolocalisation" && (
            <div className="rounded-md border border-primary/30 bg-primary/5 p-3 text-sm flex gap-2" role="note">
              <MapPin className="w-4 h-4 mt-0.5 text-primary shrink-0" />
              <p><strong>Positions approximatives.</strong> Chaque point est le centre de la commune bénéficiaire, et non l’emplacement réel d’un projet.</p>
            </div>
          )}

          <div className="relative h-[420px] sm:h-[520px]">
            {geo.isLoading ? <Skeleton className="h-full w-full" />
              : geo.isError || !geo.data ? (
                <div className="h-full grid place-items-center rounded-lg border bg-muted/40 text-center p-6">
                  <div><p className="text-sm font-medium">Les contours territoriaux n’ont pas pu être chargés.</p><Button size="sm" variant="outline" className="mt-3" onClick={() => void geo.refetch()} data-testid="button-retry-geo">Réessayer</Button></div>
                </div>
              ) : (
                <Suspense fallback={<Skeleton className="h-full w-full" />}>
                  <OverviewMap geography={geo.data} mode={mode} level={level} communeCounts={communeCounts} transversalCounts={transversalCounts} provinceCounts={provinceCounts} focus={focus} onBrowse={setBrowse} />
                </Suspense>
              )}
            {geo.data && overview.isError && <div className="absolute inset-0 z-[600] grid place-items-center bg-background/85 rounded-lg text-center p-6" role="alert"><div><p className="text-sm font-medium">Données de répartition indisponibles : la carte thématique n’est pas affichée.</p><Button size="sm" variant="outline" className="mt-3" onClick={() => void overview.refetch()} data-testid="button-retry-map-data">Réessayer</Button></div></div>}
            {geo.data && !data && !overview.isError && <div className="absolute inset-0 z-[600] grid place-items-center bg-background/60 rounded-lg text-sm font-medium" aria-live="polite">Mise à jour...</div>}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs" aria-label="Légende">
            {mode === "repartition" && (
              <div className="flex min-w-[240px] max-w-full flex-col gap-1.5" aria-label="Légende du nombre de conventions">
                <span className="font-medium">Conventions par {level === "province" ? "préfecture / province" : "commune"}</span>
                <div className="flex">
                  {legendBins(legendMax).map((bin) => (
                    <div key={bin.label} className="min-w-0 flex-1 text-center">
                      <div className="h-3" style={{ backgroundColor: bin.color }} />
                      <span className="mt-1 block text-[10px] tabular-nums text-muted-foreground">{bin.label}</span>
                    </div>
                  ))}
                </div>
                <span className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                  <i className="inline-block h-3 w-3 rounded-sm border" style={{ backgroundColor: "#e9ecef" }} />
                  Aucune convention
                </span>
              </div>
            )}
            {mode === "couverture" && <><span className="flex items-center gap-1"><i className="w-3 h-3 rounded-sm inline-block" style={{ background: "hsl(215 60% 35%)" }} />Bénéficiaire</span><span className="flex items-center gap-1"><i className="w-3 h-3 rounded-sm inline-block border" style={{ background: "#e9ecef" }} />Non couverte</span></>}
            {mode === "geolocalisation" && <span className="flex items-center gap-1"><i className="w-3 h-3 rounded-full inline-block" style={{ background: "hsl(30 70% 45%)" }} />Centre approximatif de commune (taille selon nombre)</span>}
          </div>
          <p className="text-xs text-muted-foreground flex gap-1.5"><Info className="w-3.5 h-3.5 shrink-0 mt-px" />Non couverte signifie aucune convention dans la sélection filtrée qui vous est accessible, pas nécessairement une absence d’action régionale.</p>
          <p className="text-[10px] text-muted-foreground">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="underline">OpenStreetMap contributors</a> · ODbL</p>
        </Card>

        <div className="min-w-0">
          {browse
             ? <ConventionsPanel key={`${browse.kind}-${browse.code}-${JSON.stringify(params)}`} params={browseParams} title={browse.kind === "province" ? formatProvincePrefectureName(browse.name) : browse.name} onClose={() => setBrowse(null)} />
            : <ConventionsPanel key={JSON.stringify(params)} params={params} title="Conventions de la sélection" />}
        </div>
      </div>
    </div>
  );
}
