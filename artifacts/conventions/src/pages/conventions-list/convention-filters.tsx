import { useGetOptionsFiltres } from "@workspace/api-client-react";
import { Search, FilterX, CalendarDays } from "lucide-react";
import type { FilterControls } from "./use-convention-filters";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { STATUT_CONVENTION_INITIAL_OPTIONS, STATUT_CONVENTION_RETIREE } from "@/lib/convention-options";
import { PartenaireMultiSelect } from "@/components/partenaire-multi-select";

export function ConventionFilters({
  view,
  filter,
  role,
  isServiceManager,
  sessionSelection,
  setSession,
  statutConvention,
  setStatutConvention,
  etape,
  periode,
  removeDashboardFilters,
  active,
  clear,
}: FilterControls) {
  const { q, service, natureProjet, competenceFilter, rattachement, partenaires } = view;
  const etapeLabel =
    etape === "ensemble"
      ? "Ensemble des trois statuts"
      : etape === "visees"
        ? "Visées"
        : etape === "enCoursDeVisa"
          ? "En cours de visa"
          : "En cours de signature";
  const { data: options, isPending: optionsEnChargement, isError: optionsEnErreur } = useGetOptionsFiltres();
  const sessions = options?.sessions ?? [];
  const anneesSession = [...new Set(sessions.map((date) => date.slice(0, 4)))];
  const statutsDisponibles = [
    ...new Set([...STATUT_CONVENTION_INITIAL_OPTIONS, ...(options?.statuts ?? [])]),
  ].filter((statut) => statut !== STATUT_CONVENTION_RETIREE);
  const availableCompetences = [...new Set(["Propre", "Partagée", "Transférée", ...(options?.competences ?? [])])];

  return (
    <Card className="shadow-sm">
      <CardContent className="p-4">
        {(etape || periode) && (
          <div className="mb-3 flex flex-wrap items-center gap-2 text-sm" data-testid="dashboard-filters">
            <span className="rounded-md bg-accent px-3 py-1">
              {[
                etape ? etapeLabel : undefined,
                periode === "avant2021"
                  ? "Avant 2021"
                  : periode === "de2021A2026"
                    ? "2021–2026"
                    : "Toutes les périodes",
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
            <Button variant="ghost" size="sm" onClick={removeDashboardFilters}>
              Retirer le filtre du tableau de bord
            </Button>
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
                {statutsDisponibles.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s === "En cours" ? "En cours d’exécution" : s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {isServiceManager && (
              <Select value={sessionSelection} onValueChange={setSession}>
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
                        {anneesSession.map((annee) => (
                          <SelectItem key={annee} value={annee}>
                            Toute l’année {annee}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                      <SelectSeparator />
                      <SelectGroup>
                        <SelectLabel>Par date de session</SelectLabel>
                        {sessions.map((date) => (
                          <SelectItem key={date} value={date}>
                            {date.split("-").reverse().join("/")}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </>
                  ) : (
                    <SelectItem value="sessions-indisponibles" disabled>
                      {optionsEnChargement
                        ? "Chargement des sessions…"
                        : optionsEnErreur
                          ? "Sessions indisponibles"
                          : "Aucune session enregistrée"}
                    </SelectItem>
                  )}
                </SelectContent>
              </Select>
            )}

            {role === "chef_division" && (options?.responsables.length ?? 0) > 0 && (
              <Select
                value={service || "all"}
                onValueChange={(v) => filter({ service: v === "all" ? undefined : v })}
              >
                <SelectTrigger className="w-[200px] h-10 [&>span]:truncate" data-testid="select-filter-service">
                  <SelectValue placeholder="Service" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tous les services</SelectItem>
                  {options?.responsables.map((responsable) => (
                    <SelectItem key={responsable} value={responsable}>
                      {responsable}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            {(options?.naturesProjet.length ?? 0) > 0 && (
              <Select
                value={natureProjet || "all"}
                onValueChange={(v) => filter({ natureProjet: v === "all" ? undefined : v })}
              >
                <SelectTrigger
                  className="w-[200px] h-10 [&>span]:truncate"
                  data-testid="select-filter-nature-projet"
                >
                  <SelectValue placeholder="Objet" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Toutes les natures</SelectItem>
                  {options?.naturesProjet.map((nature) => (
                    <SelectItem key={nature} value={nature}>
                      {nature}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            <Select
              value={competenceFilter || "all"}
              onValueChange={(v) => filter({ competenceFilter: v === "all" ? undefined : v })}
            >
              <SelectTrigger className="w-[200px] h-10 [&>span]:truncate" data-testid="select-filter-competence">
                <SelectValue placeholder="Compétence" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Toutes les compétences</SelectItem>
                {availableCompetences.map((competence) => (
                  <SelectItem key={competence} value={competence}>
                    {competence}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {role !== "chef_service" && role !== "chef_division" && (options?.rattachements.length ?? 0) > 0 && (
              <Select
                value={rattachement || "all"}
                onValueChange={(v) => filter({ rattachement: v === "all" ? undefined : v })}
              >
                <SelectTrigger className="w-[200px] h-10 [&>span]:truncate">
                  <SelectValue placeholder="Rattachement" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tous les rattachements</SelectItem>
                  {options?.rattachements.map((r) => (
                    <SelectItem key={r} value={r}>
                      {r}
                    </SelectItem>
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

            {active && (
              <Button
                variant="ghost"
                size="icon"
                onClick={clear}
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
  );
}
