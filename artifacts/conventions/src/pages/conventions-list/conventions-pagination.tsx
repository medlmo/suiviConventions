import { Button } from "@/components/ui/button";
import type { ConventionRowPage } from "@workspace/api-client-react";

export function ConventionsPagination({
  data,
  setPage,
}: {
  data: ConventionRowPage;
  setPage: (page: number) => void;
}) {
  const page = data.page;
  if (data.totalPages <= 1) return null;
  return (
    <div className="border-t border-border p-4 bg-muted/20 flex flex-col sm:flex-row items-center gap-3 sm:justify-between">
      <span className="text-sm text-muted-foreground">
        Affichage {(page - 1) * data.pageSize + 1} à {Math.min(page * data.pageSize, data.total)} sur {data.total}
      </span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={() => setPage(Math.max(1, page - 1))} disabled={page === 1}>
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
  );
}
