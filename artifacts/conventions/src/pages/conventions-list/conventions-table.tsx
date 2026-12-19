import { AlertCircle } from "lucide-react";
import { Link } from "wouter";
import { CLOSED_CONVENTION_STATUSES, type ConventionResults } from "./results";
import { AlerteBadge } from "@/components/alerte-badge";
import { FicheTechniqueButton } from "@/components/fiche-technique-button";
import { format } from "date-fns";
import { Skeleton } from "@/components/ui/skeleton";
import { formatMontantMAD } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ChevronUp, ChevronDown } from "lucide-react";
import type { ListConventionsTri } from "@workspace/api-client-react";
import type { ResultNavigation } from "./use-convention-filters";

export function ConventionsTable({
  data,
  isLoading,
  emptyListMessage,
  detailHref,
  linkProps,
  tri,
  ordre,
  handleSort,
}: ConventionResults & ResultNavigation) {
  const SortIcon = ({ field }: { field: ListConventionsTri }) => {
    if (tri !== field) return <div className="w-4 h-4" />;
    return ordre === "asc" ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />;
  };

  return (
    <div className="hidden md:block overflow-x-auto">
      <table className="w-full text-sm text-left">
        <thead className="text-xs text-muted-foreground uppercase bg-muted/50 border-b border-border">
          <tr>
            <th
              className="px-4 py-4 cursor-pointer hover:text-foreground transition-colors group w-12"
              onClick={() => handleSort("urgence")}
            >
              <div className="flex items-center gap-1">
                Alerte <SortIcon field="urgence" />
              </div>
            </th>
            <th
              className="px-4 py-4 cursor-pointer hover:text-foreground transition-colors group min-w-[300px]"
              onClick={() => handleSort("nomConvention")}
            >
              <div className="flex items-center gap-1">
                Convention <SortIcon field="nomConvention" />
              </div>
            </th>
            <th
              className="px-4 py-4 cursor-pointer hover:text-foreground transition-colors group w-48"
              onClick={() => handleSort("statutConvention")}
            >
              <div className="flex items-center gap-1">
                Statut / Entité <SortIcon field="statutConvention" />
              </div>
            </th>
            <th
              className="px-4 py-4 cursor-pointer hover:text-foreground transition-colors group w-40"
              onClick={() => handleSort("dernierComite")}
            >
              <div className="flex items-center gap-1">
                Dernier Comité <SortIcon field="dernierComite" />
              </div>
            </th>
            <th
              className="px-4 py-4 cursor-pointer hover:text-foreground transition-colors group w-40"
              onClick={() => handleSort("prochaineEcheance")}
            >
              <div className="flex items-center gap-1">
                Proch. Échéance <SortIcon field="prochaineEcheance" />
              </div>
            </th>
            <th className="px-4 py-4 text-right w-60">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {isLoading ? (
            Array.from({ length: 10 }).map((_, i) => (
              <tr key={i}>
                <td className="pl-4 pr-0 py-4">
                  <Skeleton className="h-4 w-4" />
                </td>
                <td className="px-4 py-4">
                  <Skeleton className="h-6 w-20 rounded-full" />
                </td>
                <td className="px-4 py-4">
                  <Skeleton className="h-4 w-full mb-2" />
                  <Skeleton className="h-3 w-3/4" />
                </td>
                <td className="px-4 py-4">
                  <Skeleton className="h-4 w-24 mb-2" />
                  <Skeleton className="h-3 w-32" />
                </td>
                <td className="px-4 py-4">
                  <Skeleton className="h-4 w-20" />
                </td>
                <td className="px-4 py-4">
                  <Skeleton className="h-4 w-20" />
                </td>
                <td className="px-4 py-4">
                  <Skeleton className="h-8 w-16 ml-auto rounded" />
                </td>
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
                style={{ animationDelay: `${i * 30}ms`, animationFillMode: "both" }}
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
                  <div
                    dir="auto"
                    className="font-semibold text-foreground text-base leading-relaxed line-clamp-2 hover:line-clamp-none transition-all"
                    title={conv.nomConvention}
                  >
                    {conv.nomConvention}
                  </div>
                  {(conv.enveloppeBudgetaire || conv.contributionRegion) && (
                    <div className="mt-2 text-xs font-medium text-muted-foreground flex gap-3">
                      {conv.enveloppeBudgetaire && (
                        <span>Budget: {formatMontantMAD(conv.enveloppeBudgetaire)}</span>
                      )}
                      {conv.contributionRegion && (
                        <span className="text-primary/80">
                          Région: {formatMontantMAD(conv.contributionRegion)}
                        </span>
                      )}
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
                      <Link href={detailHref(conv.id)} {...linkProps}>
                        Ouvrir
                      </Link>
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
  );
}
