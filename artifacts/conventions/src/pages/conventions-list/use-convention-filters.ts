import { useEffect, useMemo } from "react";
import {
  ListConventionsEtape,
  ListConventionsPeriode,
  ListConventionsTri,
  NiveauAlerte,
  type ConventionExportFilters,
} from "@workspace/api-client-react";
import { STATUT_CONVENTION_RETIREE } from "@/lib/convention-options";
import { useAuth } from "@/hooks/use-auth";
import { useListNavigation } from "./use-list-navigation";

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

export function useConventionFilters(owner: string) {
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
  const etape = Object.values(ListConventionsEtape).find((value) => value === searchParams.get("etape"));
  const periode = Object.values(ListConventionsPeriode).find((value) => value === searchParams.get("periode"));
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
    user?.role === "chef_service" || user?.role === "chef_division" ? undefined : rattachement;
  const serviceFiltre = user?.role === "chef_division" ? service : undefined;
  const sessionYear = sessionFilter?.length === 4 ? sessionFilter : undefined;
  const sessionDate = sessionFilter?.length === 10 ? sessionFilter : undefined;
  const listQuery = searchParams.toString();
  const detailHref = (conventionId: number) => `/conventions/${conventionId}${listQuery ? `?${listQuery}` : ""}`;
  const exportFilters = useMemo<ConventionExportFilters>(
    () => ({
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
    }),
    [
      q,
      alerte,
      rattachementFiltre,
      serviceFiltre,
      partenaires,
      statutConvention,
      etape,
      periode,
      sessionYear,
      sessionDate,
      natureProjet,
      competenceFilter,
      tri,
      ordre,
    ],
  );

  const handleSort = (field: ListConventionsTri) => {
    filter({ tri: field, ordre: tri === field && ordre === "asc" ? "desc" : "asc" });
  };

  const setSession = (value: string) => {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      next.delete("dateSession");
      next.delete("anneeSession");
      if (value !== "all") next.set(value.length === 4 ? "anneeSession" : "dateSession", value);
      return next;
    });
  };
  const removeDashboardFilters = () =>
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      next.delete("etape");
      next.delete("periode");
      return next;
    });
  const clear = () =>
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      for (const key of ["alerte", "statutConvention", "etape", "periode", "dateSession", "anneeSession"])
        next.delete(key);
      return next;
    }, true);

  return {
    page,
    setPage,
    exportFilters,
    results: { detailHref, linkProps, tri, ordre, handleSort },
    controls: {
      view,
      filter,
      role: user?.role,
      isServiceManager,
      sessionSelection,
      setSession,
      setStatutConvention,
      statutConvention,
      etape,
      periode,
      removeDashboardFilters,
      clear,
      active: Boolean(
        q ||
        alerte ||
        rattachementFiltre ||
        serviceFiltre ||
        partenaires.length ||
        statutConvention ||
        natureProjet ||
        competenceFilter ||
        etape ||
        periode ||
        sessionFilter,
      ),
    },
  };
}

export type FilterControls = ReturnType<typeof useConventionFilters>["controls"];
export type ResultNavigation = ReturnType<typeof useConventionFilters>["results"];
