import { AlertCircle } from "lucide-react";
import { Link } from "wouter";
import { CLOSED_CONVENTION_STATUSES, type ConventionResults } from "./results";
import { AlerteBadge } from "@/components/alerte-badge";
import { FicheTechniqueButton } from "@/components/fiche-technique-button";
import { format } from "date-fns";
import { Skeleton } from "@/components/ui/skeleton";

export function ConventionsMobileList({
  data,
  isLoading,
  emptyListMessage,
  detailHref,
  linkProps,
}: ConventionResults) {
  return (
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
                      {conv.dernierComite ? format(new Date(conv.dernierComite), "dd/MM/yyyy") : "—"}
                    </span>
                    <span className="font-medium text-foreground">
                      Échéance :{" "}
                      {conv.prochaineEcheance ? format(new Date(conv.prochaineEcheance), "dd/MM/yyyy") : "—"}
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
  );
}
