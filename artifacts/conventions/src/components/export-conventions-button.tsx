import { useEffect, useState } from "react";
import { Download, Loader2, AlertCircle } from "lucide-react";
import {
  useGetConventionExportColumns,
  getGetConventionExportColumnsQueryKey,
  type ConventionExportColumnKey,
  type ConventionExportFilters,
  type ConventionExportInput,
} from "@workspace/api-client-react";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Label } from "./ui/label";
import { RadioGroup, RadioGroupItem } from "./ui/radio-group";
import { Skeleton } from "./ui/skeleton";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "./ui/dialog";
import { ApiError, errorMessage } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export const buildExportUrl = () => `${import.meta.env.BASE_URL}api/conventions/export`;

type Scope = ConventionExportInput["scope"];

export function ExportConventionsButton({
  filters,
  filteredTotal,
  selectedIds,
}: {
  filters: ConventionExportFilters;
  filteredTotal: number | undefined;
  selectedIds: number[];
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [scope, setScope] = useState<Scope>("filtered");
  const [columns, setColumns] = useState<ConventionExportColumnKey[] | null>(null);
  const { toast } = useToast();
  const cols = useGetConventionExportColumns({
    query: { enabled: open, queryKey: getGetConventionExportColumnsQueryKey() },
  });
  const available = cols.data ?? [];

  useEffect(() => {
    if (cols.data && columns === null) setColumns(cols.data.map((c) => c.key));
  }, [cols.data, columns]);

  const chosen = columns ?? [];
  const toggleColumn = (key: ConventionExportColumnKey, on: boolean) => {
    setColumns((prev) => {
      const current = prev ?? [];
      const set = new Set(on ? [...current, key] : current.filter((k) => k !== key));
      return available.map((c) => c.key).filter((k) => set.has(k));
    });
  };

  const selectedCount = selectedIds.length;
  const scopeInvalid = scope === "selected" && selectedCount === 0;
  const canExport = !loading && !cols.isLoading && !cols.isError && chosen.length > 0 && !scopeInvalid;

  const handleOpenChange = (next: boolean) => {
    if (loading) return;
    if (next) {
      setScope("filtered");
      if (cols.data) setColumns(cols.data.map((c) => c.key));
      else setColumns(null);
    }
    setOpen(next);
  };

  const download = async () => {
    if (!canExport) return;
    setLoading(true);
    try {
      const body: ConventionExportInput = scope === "selected"
        ? {
            scope,
            columns: chosen,
            ids: selectedIds,
            filters: { tri: filters.tri, ordre: filters.ordre },
          }
        : { scope, columns: chosen, filters };
      const response = await fetch(buildExportUrl(), {
        method: "POST",
        credentials: "include",
        headers: { Accept: XLSX_TYPE, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        if (response.status === 401) window.dispatchEvent(new Event("conventions-session-expired"));
        const data = await response.json().catch(() => null);
        throw new ApiError(response.status, data?.error || "L'export n'a pas pu être téléchargé.");
      }
      if (!response.headers.get("Content-Type")?.includes(XLSX_TYPE)) {
        throw new Error("Le serveur n'a pas renvoyé un fichier Excel valide.");
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `conventions-${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      setOpen(false);
    } catch (error) {
      toast({ variant: "destructive", title: "Export impossible", description: errorMessage(error) });
    } finally {
      setLoading(false);
    }
  };

  const fmt = (n: number) => n.toLocaleString("fr-FR");

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" data-testid="button-export-open">
          <Download className="mr-2 w-4 h-4" />
          Exporter
          {selectedCount > 0 && (
            <span className="ml-2 rounded-full bg-primary/10 text-primary text-xs px-2 py-0.5 tabular-nums">{fmt(selectedCount)}</span>
          )}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl max-h-[90dvh] flex flex-col gap-4">
        <DialogHeader>
          <DialogTitle>Export Excel (.xlsx)</DialogTitle>
          <DialogDescription>Choisissez les conventions puis les colonnes à inclure dans le fichier.</DialogDescription>
        </DialogHeader>

        <fieldset className="space-y-2" disabled={loading}>
          <legend className="text-sm font-semibold mb-2">Conventions à exporter</legend>
          <RadioGroup value={scope} onValueChange={(v) => setScope(v as Scope)} className="grid sm:grid-cols-2 gap-2">
            <Label htmlFor="scope-filtered" className="flex items-start gap-3 rounded-lg border p-3 cursor-pointer has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-accent/60">
              <RadioGroupItem id="scope-filtered" value="filtered" className="mt-0.5" data-testid="radio-scope-filtered" />
              <span>
                <span className="block font-medium">Tous les résultats filtrés</span>
                <span className="block text-xs text-muted-foreground font-normal mt-0.5" data-testid="text-filtered-count">
                  {filteredTotal === undefined ? "Total en cours de calcul" : `${fmt(filteredTotal)} convention${filteredTotal > 1 ? "s" : ""}, toutes pages confondues`}
                </span>
              </span>
            </Label>
            <Label htmlFor="scope-selected" className={`flex items-start gap-3 rounded-lg border p-3 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-accent/60 ${selectedCount === 0 ? "opacity-60 cursor-not-allowed" : "cursor-pointer"}`}>
              <RadioGroupItem id="scope-selected" value="selected" disabled={selectedCount === 0} className="mt-0.5" data-testid="radio-scope-selected" />
              <span>
                <span className="block font-medium">Lignes cochées uniquement</span>
                <span className="block text-xs text-muted-foreground font-normal mt-0.5" data-testid="text-selected-count">
                  {selectedCount === 0 ? "Aucune ligne cochée dans la liste" : `${fmt(selectedCount)} convention${selectedCount > 1 ? "s" : ""} cochée${selectedCount > 1 ? "s" : ""}, indépendamment des filtres`}
                </span>
              </span>
            </Label>
          </RadioGroup>
        </fieldset>

        <fieldset className="flex min-w-0 flex-col min-h-0 flex-1" disabled={loading}>
          <legend className="text-sm font-semibold mb-2">
            Colonnes <span className="font-normal text-muted-foreground" data-testid="text-columns-count">({chosen.length} / {available.length || "—"})</span>
          </legend>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div className="flex gap-1">
              <Button type="button" variant="ghost" size="sm" disabled={!available.length || chosen.length === available.length} onClick={() => setColumns(available.map((c) => c.key))} data-testid="button-columns-all">Tout cocher</Button>
              <Button type="button" variant="ghost" size="sm" disabled={chosen.length === 0} onClick={() => setColumns([])} data-testid="button-columns-none">Tout décocher</Button>
            </div>
          </div>
          <div className="min-h-[120px] overflow-y-auto rounded-lg border bg-accent/20 p-2">
            {cols.isLoading ? (
              <div className="grid sm:grid-cols-2 gap-2 p-1">
                {Array.from({ length: 10 }).map((_, i) => <Skeleton key={i} className="h-6" />)}
              </div>
            ) : cols.isError ? (
              <div className="p-4 text-center" role="alert">
                <AlertCircle className="w-6 h-6 mx-auto mb-2 text-destructive" />
                <p className="text-sm text-destructive">{errorMessage(cols.error)}</p>
                <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => void cols.refetch()} data-testid="button-columns-retry">Réessayer</Button>
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 gap-x-3">
                {available.map((c) => {
                  const id = `export-col-${c.key}`;
                  return (
                    <div key={c.key} className="flex items-center gap-2 rounded px-2 py-1.5 hover:bg-accent/60">
                      <Checkbox id={id} checked={chosen.includes(c.key)} onCheckedChange={(v) => toggleColumn(c.key, v === true)} data-testid={`checkbox-column-${c.key}`} />
                      <Label htmlFor={id} className="text-sm font-normal cursor-pointer flex-1">{c.label}</Label>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          {!cols.isLoading && !cols.isError && chosen.length === 0 && (
            <p className="text-xs text-destructive mt-2">Cochez au moins une colonne.</p>
          )}
        </fieldset>

        <DialogFooter className="gap-2">
          <Button type="button" variant="ghost" disabled={loading} onClick={() => setOpen(false)}>Annuler</Button>
          <Button type="button" disabled={!canExport} onClick={() => void download()} data-testid="button-export-download">
            {loading ? <Loader2 className="mr-2 w-4 h-4 animate-spin" /> : <Download className="mr-2 w-4 h-4" />}
            {loading ? "Génération…" : "Télécharger"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
