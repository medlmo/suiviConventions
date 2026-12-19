import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Plus } from "lucide-react";
import { useListConventionRows, getListConventionRowsQueryKey } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ExportConventionsButton } from "@/components/export-conventions-button";
import { useAuth, errorMessage } from "@/hooks/use-auth";
import { useConventionFilters } from "./conventions-list/use-convention-filters";
import { ConventionFilters } from "./conventions-list/convention-filters";
import { ConventionsTable } from "./conventions-list/conventions-table";
import { ConventionsMobileList } from "./conventions-list/conventions-mobile-list";
import { ConventionsPagination } from "./conventions-list/conventions-pagination";

export default function ConventionsList() {
  const { user } = useAuth();
  const owner = JSON.stringify([user?.id, user?.role, user?.direction, user?.division, user?.service]);
  return <ConventionListView key={owner} owner={owner} />;
}

function ConventionListView({ owner }: { owner: string }) {
  const { user } = useAuth();
  const isServiceManager = user?.role === "chef_service";
  const { page, setPage, exportFilters, controls, results } = useConventionFilters(owner);
  const emptyListMessage =
    controls.sessionSelection !== "all"
      ? "Aucune convention ne correspond à cette sélection."
      : isServiceManager || user?.role === "chef_division"
        ? "Aucune convention attribuée à votre périmètre. Les anciennes conventions sans rattachement restent accessibles à l'administration."
        : "Aucune convention trouvée avec ces filtres.";

  // Les critères de l’export et de la liste restent identiques pendant la saisie.
  const [lastSearch, setLastSearch] = useState(exportFilters.q);
  const typing = Boolean(exportFilters.q) && exportFilters.q !== lastSearch;
  useEffect(() => {
    if (!exportFilters.q) {
      setLastSearch(undefined);
      return;
    }
    const timer = window.setTimeout(() => setLastSearch(exportFilters.q), 250);
    return () => window.clearTimeout(timer);
  }, [exportFilters.q]);
  const params = { ...exportFilters, page, pageSize: 25 };
  const query = useListConventionRows(params, {
    query: { enabled: !typing, queryKey: getListConventionRowsQueryKey(params) },
  });
  const { error, refetch } = query;
  const data = typing ? undefined : query.data;
  const isLoading = typing || query.isLoading;
  const isError = !typing && query.isError;

  // Après suppression du dernier élément de la page ou changement de périmètre.
  useEffect(() => {
    if (data && data.page === page && page > Math.max(1, data.totalPages)) setPage(Math.max(1, data.totalPages));
  }, [data, page, setPage]);

  const rows = { data, isLoading, emptyListMessage, detailHref: results.detailHref, linkProps: results.linkProps };
  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Conventions ({data?.total || 0})</h1>
          <p className="text-muted-foreground text-sm">Gérez et suivez le portefeuille de conventions.</p>
        </div>
        <div className="flex items-center gap-3">
          <ExportConventionsButton filters={exportFilters} filteredTotal={data?.total} />
          {user?.role !== "directeur" && user?.role !== "directeur_general_services" && (
            <Button asChild className="bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm">
              <Link href="/conventions/nouvelle" className="flex items-center gap-2">
                <Plus className="w-4 h-4" /> Nouvelle Convention
              </Link>
            </Button>
          )}
        </div>
      </div>

      <ConventionFilters {...controls} />
      {isError && (
        <Card>
          <CardContent className="p-8 text-center">
            <p role="alert" className="text-destructive">
              {errorMessage(error)}
            </p>
            <Button variant="outline" className="mt-4" onClick={() => void refetch()}>
              Réessayer
            </Button>
          </CardContent>
        </Card>
      )}
      {!isError && (
        <div className="bg-card rounded-xl border shadow-sm overflow-hidden flex flex-col">
          <ConventionsMobileList {...rows} />
          <ConventionsTable {...rows} {...results} />
          {data && <ConventionsPagination data={data} setPage={setPage} />}
        </div>
      )}
    </div>
  );
}
