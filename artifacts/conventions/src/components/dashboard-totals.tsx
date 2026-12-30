import { useState } from "react";
import type { ResumeAlertes, SyntheseStatutDashboard } from "@workspace/api-client-react";
import { ArrowRight, FileCheck2, PenLine, Stamp } from "lucide-react";
import { Link } from "wouter";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const nombre = new Intl.NumberFormat("fr-FR");
const montant = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 1 });
// Séparateurs de milliers rendus en espaces ordinaires : visibles en Mona Sans et points de coupure sûrs.
const grouper = (f: Intl.NumberFormat, v: number) =>
  f.formatToParts(v).map((p) => (p.type === "group" ? " " : p.type === "literal" ? p.value.replace(/[\u202f\u00a0]/g, " ") : p.value)).join("");
const fmtNombre = (v: number) => grouper(nombre, v);
const fmtPct = (v: number) => grouper(pct, v).replace(/ %$/, "\u00a0%");
const mad = (v: number) => `${grouper(montant, v)} MAD`;

function Montant({ valeur, className, testId }: { valeur: number; className?: string; testId?: string }) {
  return (
    <span data-testid={testId} className={cn("tabular-nums [overflow-wrap:anywhere]", className)}>
      {grouper(montant, valeur)}
      <span className="text-[0.62em] font-medium tracking-wide text-muted-foreground">{" MAD"}</span>
    </span>
  );
}

type Filtre = "toutes" | "avant2021" | "de2021A2026";
const FILTRES: { key: Filtre; libelle: string }[] = [
  { key: "toutes", libelle: "Toutes" },
  { key: "avant2021", libelle: "Avant 2021" },
  { key: "de2021A2026", libelle: "2021–2026" },
];
type Base = { total: number; montantGlobal: number; contributionRegionTotale: number };
const choisir = (d: SyntheseStatutDashboard, f: Filtre): Base => (f === "toutes" ? d : d.parPeriode[f]);

const TONS = {
  vert: { icone: "bg-emerald-50 text-emerald-700", valeur: "text-emerald-700", barre: "bg-emerald-700" },
  bleu: { icone: "bg-sky-50 text-sky-800", valeur: "text-sky-800", barre: "bg-sky-800" },
  ambre: { icone: "bg-amber-50 text-amber-800", valeur: "text-amber-800", barre: "bg-amber-700" },
} as const;

const ETAPES = [
  { key: "visees", titre: "Visées", Icon: FileCheck2, ton: TONS.vert },
  { key: "enCoursDeVisa", titre: "En cours de visa", Icon: Stamp, ton: TONS.bleu },
  { key: "enCoursDeSignature", titre: "En cours de signature", Icon: PenLine, ton: TONS.ambre },
] as const;

function PanneauStatut({
  id, titre, Icon, ton, donnees, filtre,
}: {
  id: string; titre: string; Icon: typeof Stamp; ton: (typeof TONS)[keyof typeof TONS];
  donnees: SyntheseStatutDashboard; filtre: Filtre;
}) {
  const sel = choisir(donnees, filtre);
  const ratio = sel.montantGlobal > 0 ? sel.contributionRegionTotale / sel.montantGlobal : null;
  const largeur = ratio === null ? 0 : Math.min(100, Math.max(0, ratio * 100));
  const titreId = `statut-${id}`;
  const params = new URLSearchParams({ etape: id });
  if (filtre !== "toutes") params.set("periode", filtre);

  return (
    <article aria-labelledby={titreId} data-testid={`panel-statut-${id}`} className="flex min-w-0 flex-col rounded-lg border bg-card p-4">
      <div className="flex items-center gap-2.5">
        <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-full", ton.icone)}>
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <h3 id={titreId} className={cn("text-sm font-semibold", ton.valeur)}>{titre}</h3>
      </div>
      <p className="mt-2.5 flex flex-wrap items-baseline gap-x-2" data-testid={`text-total-${id}`}>
        <Link
          href={`/conventions?${params.toString()}`}
          aria-label={`Voir les ${fmtNombre(sel.total)} conventions : ${titre}, ${FILTRES.find(f => f.key === filtre)?.libelle}`}
          data-testid={`link-total-${id}`}
          className={cn("rounded-sm text-3xl font-bold tabular-nums tracking-tight hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", ton.valeur)}
        >{fmtNombre(sel.total)}</Link>
        <span className="text-sm text-muted-foreground">{sel.total > 1 ? "conventions" : "convention"}</span>
      </p>
      <dl className="mt-2.5 space-y-1.5 text-sm">
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">Coût global</dt>
          <dd className="font-bold"><Montant valeur={sel.montantGlobal} testId={`text-budget-${id}`} /></dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">Contribution de la Région</dt>
          <dd className={cn("font-bold", ton.valeur)}><Montant valeur={sel.contributionRegionTotale} testId={`text-contribution-${id}`} /></dd>
        </div>
      </dl>
      <div className="mt-auto pt-3">
        <div
          role="progressbar"
          aria-label={`Part du coût global financée par la Région, ${titre}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={ratio === null ? undefined : Math.round(largeur * 10) / 10}
          aria-valuetext={ratio === null ? "Coût global non renseigné" : `${fmtPct(ratio)} du coût global`}
          className="h-1.5 overflow-hidden rounded-full bg-muted"
        >
          <div className={cn("h-full origin-left rounded-full transition-transform duration-500", ton.barre)} style={{ transform: `scaleX(${largeur / 100})` }} />
        </div>
        <p className="mt-1.5 text-xs text-muted-foreground tabular-nums" data-testid={`text-ratio-${id}`}>
          {ratio === null ? "Aucune donnée financière" : `${fmtPct(ratio)} du coût global financé par la Région`}
        </p>
      </div>
    </article>
  );
}

export function DashboardTotals({ resume, isLoading }: { resume: ResumeAlertes | undefined; isLoading: boolean }) {
  const [filtre, setFiltre] = useState<Filtre>("toutes");
  if (isLoading) return <Skeleton className="h-96 rounded-xl" />;
  if (!resume) return null;
  const autres = choisir(resume.parEtape.autres, filtre);
  // Somme stricte des trois étapes affichées pour la période choisie ; « autres » et totaux généraux exclus.
  const global = ETAPES.reduce(
    (acc, e) => {
      const d = choisir(resume.parEtape[e.key], filtre);
      return {
        total: acc.total + d.total,
        montantGlobal: acc.montantGlobal + d.montantGlobal,
        contributionRegionTotale: acc.contributionRegionTotale + d.contributionRegionTotale,
      };
    },
    { total: 0, montantGlobal: 0, contributionRegionTotale: 0 },
  );
  const ratioGlobal = global.montantGlobal > 0 ? global.contributionRegionTotale / global.montantGlobal : null;
  const libelle = FILTRES.find((f) => f.key === filtre)?.libelle;
  const globalParams = new URLSearchParams({ etape: "ensemble" });
  if (filtre !== "toutes") globalParams.set("periode", filtre);
  const kpi = "min-w-0 border-border py-1 lg:px-5 lg:first:pl-0 lg:last:pr-0 lg:[&:not(:first-child)]:border-l";
  const valeurKpi = "mt-1 text-2xl font-bold leading-tight xl:text-[1.75rem]";

  return (
    <section aria-labelledby="titre-par-statut" className="overflow-hidden rounded-xl border bg-card shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-5 py-3.5">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 id="titre-par-statut" className="font-semibold text-foreground">Synthèse des conventions</h2>
          <Link href="/conventions" data-testid="link-voir-conventions" className="inline-flex items-center gap-1 whitespace-nowrap rounded-sm text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            Voir les conventions <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </Link>
        </div>
        <div role="group" aria-label="Période de la synthèse des conventions" className="inline-flex rounded-lg bg-muted p-0.5">
          {FILTRES.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filtre === f.key}
              onClick={() => setFiltre(f.key)}
              data-testid={`button-filtre-global-${f.key}`}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                filtre === f.key ? "bg-card font-semibold text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {f.libelle}
            </button>
          ))}
        </div>
      </div>
      <div className="border-b bg-accent/60 px-5 py-4" data-testid="panel-statut-global">
        <dl aria-label={`Synthèse des trois statuts, ${libelle}`} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 lg:gap-0">
          <div className={kpi}>
            <dt className="text-xs text-muted-foreground">Nombre total</dt>
            <dd className={cn(valeurKpi, "flex flex-wrap items-baseline gap-x-2")}>
              <Link
                href={`/conventions?${globalParams.toString()}`}
                aria-label={`Voir les ${fmtNombre(global.total)} conventions de l'ensemble des trois statuts, ${libelle}`}
                data-testid="link-total-global"
                className="rounded-sm tabular-nums hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span data-testid="text-total-global">{fmtNombre(global.total)}</span>
              </Link>
              <span className="text-sm font-normal text-muted-foreground">{global.total === 1 ? "convention" : "conventions"}</span>
            </dd>
          </div>
          <div className={kpi}>
            <dt className="text-xs text-muted-foreground">Coût global</dt>
            <dd className={valeurKpi}><Montant valeur={global.montantGlobal} testId="text-budget-global" /></dd>
          </div>
          <div className={cn(kpi, "sm:col-span-2 lg:col-span-1")}>
            <dt className="text-xs text-muted-foreground">Contribution Région</dt>
            <dd className={cn(valeurKpi, "text-[#006E78] dark:text-[#74DFE4]")}><Montant valeur={global.contributionRegionTotale} testId="text-contribution-global" /></dd>
            <dd className="mt-2">
              <div
                role="progressbar"
                aria-label="Part du coût global financée par la Région"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={ratioGlobal === null ? undefined : Math.round(Math.min(100, ratioGlobal * 100) * 10) / 10}
                aria-valuetext={ratioGlobal === null ? "Aucune donnée financière" : `${fmtPct(ratioGlobal)} du coût global`}
                className="h-1.5 overflow-hidden rounded-full bg-slate-200"
              >
                <div className="h-full rounded-full bg-[#006E78] dark:bg-[#74DFE4] transition-[width] duration-300" style={{ width: `${ratioGlobal === null ? 0 : Math.min(100, Math.max(0, ratioGlobal * 100))}%` }} />
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground tabular-nums" data-testid="text-global-ratio">
                {ratioGlobal === null ? "Aucune donnée financière" : `${fmtPct(ratioGlobal)} du coût global financé par la Région`}
              </p>
            </dd>
          </div>
        </dl>
      </div>
      <div className="grid grid-cols-1 gap-2.5 bg-muted/20 p-3 sm:p-4 lg:grid-cols-3 lg:gap-3">
        {ETAPES.map((e) => (
          <PanneauStatut key={e.key} id={e.key} titre={e.titre} Icon={e.Icon} ton={e.ton} donnees={resume.parEtape[e.key]} filtre={filtre} />
        ))}
      </div>
      {autres.total > 0 && (
        <p className="border-t bg-muted/40 px-5 py-2.5 text-xs text-muted-foreground tabular-nums" data-testid="text-autres-statuts">
          Autres statuts historiques (non comptés ci-dessus, {libelle}) : {fmtNombre(autres.total)} {autres.total > 1 ? "conventions" : "convention"} · budget {mad(autres.montantGlobal)} · contribution Région {mad(autres.contributionRegionTotale)}
        </p>
      )}
    </section>
  );
}
