import { z } from "zod";
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "wouter";
import { 
  useListConventions,
  useGetOptionsFiltres,
  NiveauAlerte,
  ListConventionsTri,
  ListConventionsOrdre,
  ListConventionsEtape,
  ListConventionsPeriode,
  type ConventionExportFilters,
} from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Search, Plus, FilterX, AlertCircle, CalendarDays, ChevronDown, ChevronUp } from "lucide-react";
import { ExportConventionsButton } from "@/components/export-conventions-button";
import { AlerteBadge } from "@/components/alerte-badge";
import { FicheTechniqueButton } from "@/components/fiche-technique-button";
import { format } from "date-fns";
import { Skeleton } from "@/components/ui/skeleton";
import { formatMontantMAD } from "@/lib/utils";
import {
  STATUT_CONVENTION_INITIAL_OPTIONS,
  STATUT_CONVENTION_RETIREE,
} from "@/lib/convention-options";
import { useAuth, errorMessage } from "@/hooks/use-auth";
import { PartenaireMultiSelect } from "@/components/partenaire-multi-select";

const CLOSED_CONVENTION_STATUSES = ["Arrivée à terme", "Résiliée"];

function readSessionFilter(searchParams: URLSearchParams): string | undefined {
  const sessionDate = searchParams.get("dateSession");
  if (sessionDate && /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(sessionDate)) {
    const date = new Date(`${sessionDate}T00:00:00.000Z`);
    if (!Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === sessionDate) {
      return sessionDate;
    }
  }

  const sessionYear = searchParams.get("anneeSession");
  return sessionYear && /^(?!0000)\d{4}$/.test(sessionYear) ? sessionYear : undefined;
}

// Les critères libres ne doivent pas figurer dans l’URL ni dans un stockage partagé.
const listViewSchema = z.object({
  page: z.number().int().positive(),
  q: z.string(),
  rattachement: z.string().optional(),
  service: z.string().optional(),
  partenaires: z.array(z.string()),
  natureProjet: z.string().optional(),
  competenceFilter: z.string().optional(),
  tri: z.enum(ListConventionsTri),
  ordre: z.enum(ListConventionsOrdre),
});

type ListView = z.infer<typeof listViewSchema>;
const initialView: ListView = { page: 1, q: "", partenaires: [], tri: "urgence", ordre: "asc" };

function restoreView(owner: string): ListView {
  const entry = window.history.state?.conventionList;
  if (entry?.owner !== owner) return initialView;
  const parsed = listViewSchema.safeParse(entry.view);
  return parsed.success ? parsed.data : initialView;
}

function useListNavigation(owner: string) {
  const [params, navigate] = useSearchParams();
  const [view, setView] = useState(() => restoreView(owner));
  useEffect(() => {
    // Un retour entre deux jeux de filtres peut laisser le composant monté.
    const restore = () => setView(restoreView(owner));
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [owner]);

  const state = useMemo(() => ({ conventionList: { owner, view } }), [owner, view]);
  const remember = useCallback(() => {
    window.history.replaceState({ ...window.history.state, ...state }, "");
  }, [state]);
  useLayoutEffect(() => {
    // Effacer une recherche doit aussi la retirer de l’entrée courante avant un rechargement.
    if (!view.q) {
      remember();
      return;
    }
    // Ne pas réécrire l’historique à chaque frappe. Le clic sur une fiche force la sauvegarde.
    const timer = window.setTimeout(remember, 250);
    window.addEventListener("pagehide", remember);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", remember);
    };
  }, [remember, view.q]);
  const setSearchParams = useCallback((update: (prev: URLSearchParams) => URLSearchParams, reset = false) => {
    remember();
    const next = reset
      ? { ...initialView, tri: view.tri, ordre: view.ordre }
      : { ...view, page: 1 };
    setView(next);
    navigate(update, { state: { conventionList: { owner, view: next } } });
  }, [navigate, owner, remember, view]);
  const filter = (patch: Partial<ListView>) => setView(prev => ({ ...prev, ...patch, page: 1 }));
  const setPage = useCallback((page: number) => setView(prev => ({ ...prev, page })), []);

  return { params, setSearchParams, view, filter, setPage, linkProps: { state, onClick: remember } };
}

export default function ConventionsList() {
  const { user } = useAuth();
  const owner = JSON.stringify([user?.id, user?.role, user?.direction, user?.division, user?.service]);
  return <ConventionListView key={owner} owner={owner} />;
}

function ConventionListView({ owner }: { owner: string }) {
  const { user } = useAuth();
  const isServiceManager = user?.role === "chef_service";
  const { params: searchParams, setSearchParams, view, filter, setPage, linkProps } = useListNavigation(owner);
  const { page, q, rattachement, service, partenaires, natureProjet, competenceFilter, tri, ordre } = view;
  const sessionFilter = isServiceManager ? readSessionFilter(searchParams) : undefined;
  const sessionSelection = sessionFilter ?? "all";
  const alerteParam = searchParams.get("alerte");
  const alerte = Object.values(NiveauAlerte).find((niveau) => niveau === alerteParam);
  const statutRetireFiltre = searchParams.get("statutConvention") === STATUT_CONVENTION_RETIREE;
  const statutConvention = statutRetireFiltre ? undefined : searchParams.get("statutConvention") || undefined;
  const etape = Object.values(ListConventionsEtape).find(value => value === searchParams.get("etape"));
  const periode = Object.values(ListConventionsPeriode).find(value => value === searchParams.get("periode"));
  const etapeLabel = etape === "ensemble" ? "Ensemble des trois statuts" : etape === "visees" ? "Visées" : etape === "enCoursDeVisa" ? "En cours de visa" : "En cours de signature";
  useEffect(() => {
    if (!statutRetireFiltre) return;
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      next.delete("statutConvention");
      return next;
    });
  }, [statutRetireFiltre, setSearchParams]);
  const setStatutConvention = (statut: string | undefined) => {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      if (statut && statut !== "all") next.set("statutConvention", statut);
      else next.delete("statutConvention");
      next.delete("etape");
      return next;
    });
  };
  const rattachementFiltre =
    user?.role === "chef_service" || user?.role === "chef_division"
      ? undefined
      : rattachement;
  const serviceFiltre = user?.role === "chef_division" ? service : undefined;
  const sessionYear = sessionFilter?.length === 4 ? sessionFilter : undefined;
  const sessionDate = sessionFilter?.length === 10 ? sessionFilter : undefined;
  const listQuery = searchParams.toString();
  const detailHref = (conventionId: number) =>
    `/conventions/${conventionId}${listQuery ? `?${listQuery}` : ""}`;
  const emptyListMessage = sessionFilter
    ? "Aucune convention ne correspond à cette sélection."
    : isServiceManager || user?.role === "chef_division"
      ? "Aucune convention attribuée à votre périmètre. Les anciennes conventions sans rattachement restent accessibles à l'administration."
      : "Aucune convention trouvée avec ces filtres.";

  const exportFilters = useMemo<ConventionExportFilters>(() => ({
    q: q || undefined,
    alerte,
    rattachement: rattachementFiltre && rattachementFiltre !== "all" ? rattachementFiltre : undefined,
    responsableProjet: serviceFiltre && serviceFiltre !== "all" ? serviceFiltre : undefined,
    partenaires: partenaires.length ? partenaires : undefined,
    statutConvention: statutConvention && statutConvention !== "all" ? statutConvention : undefined,
    etape,
    periode,
    anneeSession: sessionYear,
    dateSession: sessionDate,
    nature: natureProjet,
    competence: competenceFilter,
    tri,
    ordre,
  }), [q, alerte, rattachementFiltre, serviceFiltre, partenaires, statutConvention, etape, periode, sessionYear, sessionDate, natureProjet, competenceFilter, tri, ordre]);

  const { data, isLoading, isError, error, refetch } = useListConventions({
    ...exportFilters, page, pageSize: 25,
  });

  // Après suppression du dernier élément de la page ou changement de périmètre.
  useEffect(() => {
    if (data && data.page === page && page > Math.max(1, data.totalPages)) setPage(Math.max(1, data.totalPages));
  }, [data, page, setPage]);

  const { data: options, isPending: optionsEnChargement, isError: optionsEnErreur } = useGetOptionsFiltres();
  const sessions = options?.sessions ?? [];
  const anneesSession = [...new Set(sessions.map(date => date.slice(0, 4)))];
  const statutsDisponibles = [...new Set([
    ...STATUT_CONVENTION_INITIAL_OPTIONS,
    ...(options?.statuts ?? []),
  ])].filter((statut) => statut !== STATUT_CONVENTION_RETIREE);
  const availableCompetences = [...new Set([
    "Propre",
    "Partagée",
    "Transférée",
    ...(options?.competences ?? []),
  ])];

  const handleSort = (field: ListConventionsTri) => {
    filter({ tri: field, ordre: tri === field && ordre === "asc" ? "desc" : "asc" });
  };

  const SortIcon = ({ field }: { field: ListConventionsTri }) => {
    if (tri !== field) return <div className="w-4 h-4" />;
    return ordre === "asc" ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />;
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Conventions ({data?.total || 0})</h1>
          <p className="text-muted-foreground text-sm">Gérez et suivez le portefeuille de conventions.</p>
        </div>
        <div className="flex items-center gap-3">
          <ExportConventionsButton filters={exportFilters} filteredTotal={data?.total} />
          {user?.role !== "directeur" && user?.role !== "directeur_general_services" && <Button asChild className="bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm">
            <Link href="/conventions/nouvelle" className="flex items-center gap-2">
              <Plus className="w-4 h-4" /> Nouvelle Convention
            </Link>
          </Button>}
        </div>
      </div>

      <Card className="shadow-sm">
        <CardContent className="p-4">
          {(etape || periode) && (
            <div className="mb-3 flex flex-wrap items-center gap-2 text-sm" data-testid="dashboard-filters">
              <span className="rounded-md bg-accent px-3 py-1">
                {[etape ? etapeLabel : undefined, periode === "avant2021" ? "Avant 2021" : periode === "de2021A2026" ? "2021–2026" : "Toutes les périodes"].filter(Boolean).join(" · ")}
              </span>
              <Button variant="ghost" size="sm" onClick={() => {
                setSearchParams(previous => {
                  const next = new URLSearchParams(previous);
                  next.delete("etape");
                  next.delete("periode");
                  return next;
                });
              }}>Retirer le filtre du tableau de bord</Button>
            </div>
          )}
          <div className="flex flex-col lg:flex-row gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input 
                placeholder="Rechercher (intitulé en arabe ou en français, responsable, etc.)..."
                value={q}
                onChange={(e) => filter({ q: e.target.value })}
                className="pl-9 h-10 w-full bg-accent/20"
                dir="auto"
              />
            </div>
            
            <div className="grid grid-cols-1 sm:grid-cols-3 lg:flex lg:flex-wrap items-center gap-3 [&_button[role=combobox]]:w-full lg:[&_button[role=combobox]]:w-auto">
              {/* Les statuts de pré-visa restent filtrables même avant la première
                  convention enregistrée avec ces valeurs. */}
              <Select value={statutConvention || "all"} onValueChange={(v) => setStatutConvention(v)}>
                <SelectTrigger className="w-[160px] h-10">
                  <SelectValue placeholder="Statut" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tous les statuts</SelectItem>
                  {statutsDisponibles.map(s => (
                    <SelectItem key={s} value={s}>
                      {s === "En cours" ? "En cours d’exécution" : s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {isServiceManager && (
                <Select value={sessionSelection} onValueChange={value => {
                  setSearchParams(previous => {
                    const next = new URLSearchParams(previous);
                    next.delete("dateSession");
                    next.delete("anneeSession");
                    if (value !== "all") {
                      next.set(value.length === 4 ? "anneeSession" : "dateSession", value);
                    }
                    return next;
                  });
                }}>
                  <SelectTrigger className="h-10 min-w-[185px] gap-2 [&>span]:mr-auto" aria-label="Session">
                    <CalendarDays className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent align="start">
                    <SelectItem value="all">Toutes les sessions</SelectItem>
                    {sessions.length > 0 ? (
                      <>
                        <SelectSeparator />
                        <SelectGroup>
                          <SelectLabel>Par année</SelectLabel>
                          {anneesSession.map(annee => (
                            <SelectItem key={annee} value={annee}>Toute l’année {annee}</SelectItem>
                          ))}
                        </SelectGroup>
                        <SelectSeparator />
                        <SelectGroup>
                          <SelectLabel>Par date de session</SelectLabel>
                          {sessions.map(date => (
                            <SelectItem key={date} value={date}>{date.split("-").reverse().join("/")}</SelectItem>
                          ))}
                        </SelectGroup>
                      </>
                    ) : (
                      <SelectItem value="sessions-indisponibles" disabled>
                        {optionsEnChargement ? "Chargement des sessions…" : optionsEnErreur ? "Sessions indisponibles" : "Aucune session enregistrée"}
                      </SelectItem>
                    )}
                  </SelectContent>
                </Select>
              )}

              {user?.role === "chef_division" && (options?.responsables.length ?? 0) > 0 && (
                <Select value={service || "all"} onValueChange={(v) => filter({ service: v === "all" ? undefined : v })}>
                  <SelectTrigger className="w-[200px] h-10 [&>span]:truncate" data-testid="select-filter-service">
                    <SelectValue placeholder="Service" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Tous les services</SelectItem>
                    {options?.responsables.map((responsable) => (
                      <SelectItem key={responsable} value={responsable}>{responsable}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              {(options?.naturesProjet.length ?? 0) > 0 && (
                <Select value={natureProjet || "all"} onValueChange={(v) => filter({ natureProjet: v === "all" ? undefined : v })}>
                  <SelectTrigger className="w-[200px] h-10 [&>span]:truncate" data-testid="select-filter-nature-projet">
                    <SelectValue placeholder="Objet" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Toutes les natures</SelectItem>
                    {options?.naturesProjet.map((nature) => (
                      <SelectItem key={nature} value={nature}>{nature}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              <Select value={competenceFilter || "all"} onValueChange={(v) => filter({ competenceFilter: v === "all" ? undefined : v })}>
                <SelectTrigger className="w-[200px] h-10 [&>span]:truncate" data-testid="select-filter-competence">
                  <SelectValue placeholder="Compétence" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Toutes les compétences</SelectItem>
                  {availableCompetences.map((competence) => (
                    <SelectItem key={competence} value={competence}>{competence}</SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {user?.role !== "chef_service" && user?.role !== "chef_division" && (options?.rattachements.length ?? 0) > 0 && (
              <Select value={rattachement || "all"} onValueChange={(v) => filter({ rattachement: v === "all" ? undefined : v })}>
                <SelectTrigger className="w-[200px] h-10 [&>span]:truncate">
                  <SelectValue placeholder="Rattachement" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tous les rattachements</SelectItem>
                  {options?.rattachements.map(r => (
                    <SelectItem key={r} value={r}>{r}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              )}

              {(options?.partenaires.length ?? 0) > 0 && (
                <PartenaireMultiSelect
                  options={options?.partenaires ?? []}
                  selected={partenaires}
                  onChange={(next) => filter({ partenaires: next })}
                />
              )}

              {(q || alerte || rattachementFiltre || serviceFiltre || partenaires.length > 0 || statutConvention || natureProjet || competenceFilter || etape || periode || sessionFilter) && (
                <Button 
                  variant="ghost" 
                  size="icon" 
                  onClick={() => {
                    setSearchParams((previous) => {
                      const next = new URLSearchParams(previous);
                      next.delete("alerte");
                      next.delete("statutConvention");
                      next.delete("etape");
                      next.delete("periode");
                      next.delete("dateSession");
                      next.delete("anneeSession");
                      return next;
                    }, true);
                  }}
                  className="h-10 w-10 text-muted-foreground hover:text-destructive"
                  title="Effacer les filtres"
                >
                  <FilterX className="w-4 h-4" />
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {isError && <Card><CardContent className="p-8 text-center"><p role="alert" className="text-destructive">{errorMessage(error)}</p><Button variant="outline" className="mt-4" onClick={() => void refetch()}>Réessayer</Button></CardContent></Card>}
      {!isError && <div className="bg-card rounded-xl border shadow-sm overflow-hidden flex flex-col">
        {/* Sur mobile, le tableau devient une liste de cartes : un tableau à six
            colonnes forcerait un défilement horizontal, et les noms arabes,
            alignés à droite, démarreraient hors de l'écran. */}
        <div className="md:hidden divide-y divide-border">
          {isLoading ? (
            Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="p-4 space-y-2">
                <Skeleton className="h-5 w-24 rounded-full" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-3 w-2/3" />
              </div>
            ))
          ) : data?.items.length === 0 ? (
            <div className="px-4 py-12 text-center text-muted-foreground">
              <AlertCircle className="w-8 h-8 mx-auto mb-2 opacity-50" />
              {emptyListMessage}
            </div>
          ) : (
            data?.items.map((conv) => (
              <div key={conv.id} className="p-4 transition-colors">
                <div className="min-w-0">
                <Link href={detailHref(conv.id)} {...linkProps}>
                  <div className="active:bg-accent/40 transition-colors">
                    {CLOSED_CONVENTION_STATUSES.includes(conv.statutConvention ?? "") ? (
                      <span className="inline-flex rounded-full border bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
                        {conv.statutConvention}
                      </span>
                    ) : (
                      <AlerteBadge alerte={conv.alerte} />
                    )}
                    <div dir="auto" className="mt-2 font-semibold leading-relaxed line-clamp-3">
                      {conv.nomConvention}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span>
                        Dernier comité :{" "}
                        {conv.dernierComite
                          ? format(new Date(conv.dernierComite), "dd/MM/yyyy")
                          : "—"}
                      </span>
                      <span className="font-medium text-foreground">
                        Échéance :{" "}
                        {conv.prochaineEcheance
                          ? format(new Date(conv.prochaineEcheance), "dd/MM/yyyy")
                          : "—"}
                      </span>
                    </div>
                  </div>
                </Link>
                <div className="mt-3 flex justify-end">
                  <FicheTechniqueButton conventionId={conv.id} />
                </div>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-muted-foreground uppercase bg-muted/50 border-b border-border">
              <tr>
                <th className="px-4 py-4 cursor-pointer hover:text-foreground transition-colors group w-12" onClick={() => handleSort("urgence")}>
                  <div className="flex items-center gap-1">Alerte <SortIcon field="urgence" /></div>
                </th>
                <th className="px-4 py-4 cursor-pointer hover:text-foreground transition-colors group min-w-[300px]" onClick={() => handleSort("nomConvention")}>
                  <div className="flex items-center gap-1">Convention <SortIcon field="nomConvention" /></div>
                </th>
                <th className="px-4 py-4 cursor-pointer hover:text-foreground transition-colors group w-48" onClick={() => handleSort("statutConvention")}>
                  <div className="flex items-center gap-1">Statut / Entité <SortIcon field="statutConvention" /></div>
                </th>
                <th className="px-4 py-4 cursor-pointer hover:text-foreground transition-colors group w-40" onClick={() => handleSort("dernierComite")}>
                  <div className="flex items-center gap-1">Dernier Comité <SortIcon field="dernierComite" /></div>
                </th>
                <th className="px-4 py-4 cursor-pointer hover:text-foreground transition-colors group w-40" onClick={() => handleSort("prochaineEcheance")}>
                  <div className="flex items-center gap-1">Proch. Échéance <SortIcon field="prochaineEcheance" /></div>
                </th>
                <th className="px-4 py-4 text-right w-60">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {isLoading ? (
                Array.from({ length: 10 }).map((_, i) => (
                  <tr key={i}>
                    <td className="pl-4 pr-0 py-4"><Skeleton className="h-4 w-4" /></td>
                    <td className="px-4 py-4"><Skeleton className="h-6 w-20 rounded-full" /></td>
                    <td className="px-4 py-4"><Skeleton className="h-4 w-full mb-2" /><Skeleton className="h-3 w-3/4" /></td>
                    <td className="px-4 py-4"><Skeleton className="h-4 w-24 mb-2" /><Skeleton className="h-3 w-32" /></td>
                    <td className="px-4 py-4"><Skeleton className="h-4 w-20" /></td>
                    <td className="px-4 py-4"><Skeleton className="h-4 w-20" /></td>
                    <td className="px-4 py-4"><Skeleton className="h-8 w-16 ml-auto rounded" /></td>
                  </tr>
                ))
              ) : data?.items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-muted-foreground">
                    <AlertCircle className="w-8 h-8 mx-auto mb-2 opacity-50" />
                    {emptyListMessage}
                  </td>
                </tr>
              ) : (
                data?.items.map((conv, i) => (
                  <tr 
                    key={conv.id} 
                    className="hover:bg-accent/30 transition-colors animate-in fade-in slide-in-from-bottom-2"
                    style={{ animationDelay: `${i * 30}ms`, animationFillMode: 'both' }}
                  >
                    <td className="px-4 py-4 align-top">
                      {CLOSED_CONVENTION_STATUSES.includes(conv.statutConvention ?? "") ? (
                        <span className="inline-flex rounded-full border bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
                          {conv.statutConvention}
                        </span>
                      ) : (
                        <AlerteBadge alerte={conv.alerte} />
                      )}
                    </td>
                    <td className="px-4 py-4 align-top max-w-[400px]">
                      <div dir="auto" className="font-semibold text-foreground text-base leading-relaxed line-clamp-2 hover:line-clamp-none transition-all" title={conv.nomConvention}>
                        {conv.nomConvention}
                      </div>
                      {(conv.enveloppeBudgetaire || conv.contributionRegion) && (
                        <div className="mt-2 text-xs font-medium text-muted-foreground flex gap-3">
                          {conv.enveloppeBudgetaire && <span>Budget: {formatMontantMAD(conv.enveloppeBudgetaire)}</span>}
                          {conv.contributionRegion && <span className="text-primary/80">Région: {formatMontantMAD(conv.contributionRegion)}</span>}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-4 align-top">
                      <div className="font-medium text-foreground text-sm">
                        {conv.statutConvention === "En cours"
                          ? "En cours d’exécution"
                          : conv.statutConvention || "Non défini"}
                      </div>
                      <div className="text-xs text-muted-foreground mt-1 line-clamp-2" title={conv.rattachement || ""}>
                        {conv.rattachement || "-"}
                      </div>
                    </td>
                    <td className="px-4 py-4 align-top text-sm">
                      <div className="font-medium">
                        {conv.dernierComite ? format(new Date(conv.dernierComite), "dd/MM/yyyy") : "-"}
                      </div>
                    </td>
                    <td className="px-4 py-4 align-top text-sm">
                      <div className="font-bold text-foreground">
                        {conv.prochaineEcheance ? format(new Date(conv.prochaineEcheance), "dd/MM/yyyy") : "-"}
                      </div>
                    </td>
                    <td className="px-4 py-4 align-top text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Button variant="secondary" size="sm" asChild className="font-medium">
                          <Link href={detailHref(conv.id)} {...linkProps}>Ouvrir</Link>
                        </Button>
                        <FicheTechniqueButton conventionId={conv.id} />
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        
        {data && data.totalPages > 1 && (
          <div className="border-t border-border p-4 bg-muted/20 flex flex-col sm:flex-row items-center gap-3 sm:justify-between">
            <span className="text-sm text-muted-foreground">
              Affichage {(page - 1) * data.pageSize + 1} à{" "}
              {Math.min(page * data.pageSize, data.total)} sur {data.total}
            </span>
            <div className="flex gap-2">
              <Button 
                variant="outline" 
                size="sm" 
                onClick={() => setPage(Math.max(1, page - 1))}
                disabled={page === 1}
              >
                Précédent
              </Button>
              <Button 
                variant="outline" 
                size="sm" 
                onClick={() => setPage(Math.min(data.totalPages, page + 1))}
                disabled={page === data.totalPages}
              >
                Suivant
              </Button>
            </div>
          </div>
        )}
      </div>}
    </div>
  );
}
