import { ArrowLeft, AlertTriangle, RefreshCw, WifiOff, Info } from "lucide-react";
import { errorMessage, isNetworkError } from "@/hooks/use-auth";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export function ConventionSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-10 w-32" />
      <Skeleton className="h-32 w-full" />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Skeleton className="h-[400px] w-full" />
        <Skeleton className="h-[400px] w-full" />
      </div>
    </div>
  );
}

export function ConventionLoadFailure({
  error,
  missing: introuvable,
  navigateToList,
  refetch,
}: {
  error: unknown;
  missing: boolean;
  navigateToList: () => void;
  refetch: () => void;
}) {
  const networkFailure = isNetworkError(error);
  return (
    <div className="space-y-6">
      <Button variant="ghost" onClick={navigateToList} className="gap-2">
        <ArrowLeft className="w-4 h-4" />
        Retour à la liste
      </Button>
      <Card className="border-destructive/30 bg-destructive/5">
        <CardContent className="p-6">
          <div className="flex items-start gap-3">
            {introuvable ? (
              <Info className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
            ) : networkFailure ? (
              <WifiOff className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
            )}
            <div className="flex-1">
              <p className="font-semibold text-destructive">
                {introuvable ? "Cette convention est introuvable." : "La convention n’a pas pu être chargée."}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {introuvable
                  ? "Elle a peut-être été supprimée, ou le lien utilisé n’est plus valide."
                  : errorMessage(error)}
              </p>
              {!introuvable && (
                <Button variant="outline" size="sm" className="mt-3" onClick={() => void refetch()}>
                  <RefreshCw className="w-4 h-4 mr-2" />
                  Réessayer
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
