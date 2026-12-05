import "./_group.css";
import { useState, type AnchorHTMLAttributes, type ReactNode } from "react";
import { ArrowRight, FileCheck2, PenLine, Stamp } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type VentilationSessions = { avant2021: SyntheseStatutDashboard; de2021A2026: SyntheseStatutDashboard };
type SyntheseStatutDashboard = { total: number; montantGlobal: number; contributionRegionTotale: number; parPeriode: VentilationSessions };
type Base = { total: number; montantGlobal: number; contributionRegionTotale: number };
type ResumeAlertes = { parEtape: { visees: SyntheseStatutDashboard; enCoursDeVisa: SyntheseStatutDashboard; enCoursDeSignature: SyntheseStatutDashboard; autres: SyntheseStatutDashboard } };
function Link({ href, children, ...rest }: { href: string; children: ReactNode } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href">) {
  return <a href={"#" + href} onClick={(e) => e.preventDefault()} {...rest}>{children}</a>;
}

const nombre = new Intl.NumberFormat("fr-FR");
const montant = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
const pct = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 1 });
const mad = (v: number) => `${montant.format(v)} MAD`;

type Filtre = "toutes" | "avant2021" | "de2021A2026";
const FILTRES: { key: Filtre; libelle: string }[] = [
  { key: "toutes", libelle: "Toutes" },
  { key: "avant2021", libelle: "Avant 2021" },
  { key: "de2021A2026", libelle: "2021–2026" },
];

const TONS = {
  vert: { icone: "bg-emerald-50 text-emerald-700", valeur: "text-emerald-700", barre: "bg-emerald-700", actif: "border-emerald-700 bg-emerald-50 text-emerald-800" },
  bleu: { icone: "bg-sky-50 text-sky-800", valeur: "text-sky-800", barre: "bg-sky-800", actif: "border-sky-800 bg-sky-50 text-sky-900" },
  ambre: { icone: "bg-amber-50 text-amber-800", valeur: "text-amber-800", barre: "bg-amber-700", actif: "border-amber-700 bg-amber-50 text-amber-900" },
} as const;

const ETAPES = [
  { key: "visees", titre: "Visées", Icon: FileCheck2, ton: TONS.vert },
  { key: "enCoursDeVisa", titre: "En cours de visa", Icon: Stamp, ton: TONS.bleu },
  { key: "enCoursDeSignature", titre: "En cours de signature", Icon: PenLine, ton: TONS.ambre },
] as const;

function PanneauStatut({
  id, titre, Icon, ton, donnees,
}: {
  id: string; titre: string; Icon: typeof Stamp; ton: (typeof TONS)[keyof typeof TONS]; donnees: SyntheseStatutDashboard;
}) {
  const [filtre, setFiltre] = useState<Filtre>("toutes");
  const sel = filtre === "toutes" ? donnees : donnees.parPeriode[filtre];
  const ratio = sel.montantGlobal > 0 ? sel.contributionRegionTotale / sel.montantGlobal : null;
  const largeur = ratio === null ? 0 : Math.min(100, Math.max(0, ratio * 100));
  const titreId = `statut-${id}`;
  const params = new URLSearchParams({ etape: id });
  if (filtre !== "toutes") params.set("periode", filtre);

  return (
    <article aria-labelledby={titreId} data-testid={`panel-statut-${id}`} className="flex min-w-0 flex-col rounded-lg border bg-card p-4 sm:p-5">
      <div className="flex items-center gap-3">
        <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-full", ton.icone)}>
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <h3 id={titreId} className="font-semibold text-foreground">{titre}</h3>
      </div>
      <p className="mt-3 flex items-baseline gap-2" data-testid={`text-total-${id}`}>
        <Link
          href={`/conventions?${params.toString()}`}
          aria-label={`Voir les ${nombre.format(sel.total)} conventions : ${titre}, ${FILTRES.find(f => f.key === filtre)?.libelle}`}
          data-testid={`link-total-${id}`}
          className="rounded-sm text-4xl font-bold tabular-nums tracking-tight hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >{nombre.format(sel.total)}</Link>
        <span className="text-sm text-muted-foreground">{sel.total > 1 ? "conventions" : "convention"}</span>
      </p>
      <dl className="mt-3 space-y-2 text-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <dt className="text-muted-foreground">Budget alloué</dt>
          <dd className="font-bold tabular-nums" data-testid={`text-budget-${id}`}>{mad(sel.montantGlobal)}</dd>
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <dt className="text-muted-foreground">Contribution de la Région</dt>
          <dd className={cn("font-bold tabular-nums", ton.valeur)} data-testid={`text-contribution-${id}`}>{mad(sel.contributionRegionTotale)}</dd>
        </div>
      </dl>
      <div
        role="progressbar"
        aria-label={`Part du budget financée par la Région, ${titre}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={ratio === null ? undefined : Math.round(largeur * 10) / 10}
        aria-valuetext={ratio === null ? "Budget non renseigné" : `${pct.format(ratio)} du budget`}
        className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted"
      >
        <div className={cn("h-full origin-left rounded-full transition-transform duration-500", ton.barre)} style={{ transform: `scaleX(${largeur / 100})` }} />
      </div>
      <p className="mt-2 text-xs text-muted-foreground tabular-nums" data-testid={`text-ratio-${id}`}>
        {ratio === null ? "Aucune donnée financière" : `${pct.format(ratio)} du budget financé par la Région`}
      </p>
      <div className="mt-auto pt-4">
        <div className="border-t border-border pt-3">
          <div role="group" aria-label={`Période, ${titre}`} className="flex flex-wrap gap-1.5">
            {FILTRES.map((f) => (
              <button
                key={f.key}
                type="button"
                aria-pressed={filtre === f.key}
                onClick={() => setFiltre(f.key)}
                data-testid={`button-filtre-${id}-${f.key}`}
                className={cn(
                  "rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  filtre === f.key ? cn(ton.actif, "font-semibold") : "border-border bg-card text-muted-foreground hover:bg-accent",
                )}
              >
                {f.libelle}
              </button>
            ))}
          </div>
        </div>
      </div>
    </article>
  );
}

function DashboardTotals({ resume, isLoading }: { resume: ResumeAlertes | undefined; isLoading: boolean }) {
  if (isLoading) return <Skeleton className="h-96 rounded-xl" />;
  if (!resume) return null;
  const autres = resume.parEtape.autres;
  // Somme stricte des trois étapes affichées (toutes périodes) ; « autres » et totaux généraux exclus.
  const global = ETAPES.reduce(
    (acc, e) => {
      const d = resume.parEtape[e.key];
      return {
        total: acc.total + d.total,
        montantGlobal: acc.montantGlobal + d.montantGlobal,
        contributionRegionTotale: acc.contributionRegionTotale + d.contributionRegionTotale,
      };
    },
    { total: 0, montantGlobal: 0, contributionRegionTotale: 0 },
  );
  const ratioGlobal = global.montantGlobal > 0 ? global.contributionRegionTotale / global.montantGlobal : null;

  return (
    <section aria-labelledby="titre-par-statut" className="overflow-hidden rounded-xl border bg-card shadow-sm">
      <div className="flex items-center justify-between gap-3 border-b px-5 py-4">
        <h2 id="titre-par-statut" className="font-semibold text-foreground">Synthèse des conventions</h2>
        <Link href="/conventions" data-testid="link-voir-conventions" className="inline-flex items-center gap-1 rounded-sm text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          Voir les conventions <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </Link>
      </div>
      <div className="border-b bg-accent/60 px-5 py-4" data-testid="panel-statut-global">
        <dl aria-label="Synthèse des trois statuts" className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">Nombre total</dt>
            <dd className="mt-1 flex items-baseline gap-2">
              <span className="text-3xl font-bold tabular-nums tracking-tight" data-testid="text-total-global">{nombre.format(global.total)}</span>
              <span className="text-sm text-muted-foreground">{global.total === 1 ? "convention" : "conventions"}</span>
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">Budget global</dt>
            <dd className="mt-1 text-base font-bold tabular-nums sm:text-lg" data-testid="text-budget-global">{mad(global.montantGlobal)}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">Contribution Région</dt>
            <dd className="mt-1 text-base font-bold tabular-nums text-emerald-700 sm:text-lg" data-testid="text-contribution-global">{mad(global.contributionRegionTotale)}</dd>
            <p className="mt-1 text-xs text-muted-foreground tabular-nums" data-testid="text-global-ratio">
              {ratioGlobal === null ? "Aucune donnée financière" : `${pct.format(ratioGlobal)} du budget financé par la Région`}
            </p>
            <div
              role="progressbar"
              aria-label="Part du budget global financée par la Région"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={ratioGlobal === null ? undefined : Math.round(Math.min(100, ratioGlobal * 100) * 10) / 10}
              aria-valuetext={ratioGlobal === null ? "Aucune donnée financière" : `${pct.format(ratioGlobal)} du budget global`}
              className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200"
            >
              <div className="h-full rounded-full bg-emerald-700 transition-[width] duration-300" style={{ width: `${ratioGlobal === null ? 0 : Math.min(100, Math.max(0, ratioGlobal * 100))}%` }} />
            </div>
          </div>
        </dl>
      </div>
      <div className="grid grid-cols-1 gap-2.5 bg-muted/20 p-3 sm:p-4 lg:grid-cols-3 lg:gap-3">
        {ETAPES.map((e) => (
          <PanneauStatut key={e.key} id={e.key} titre={e.titre} Icon={e.Icon} ton={e.ton} donnees={resume.parEtape[e.key]} />
        ))}
      </div>
      {autres.total > 0 && (
        <p className="border-t bg-muted/40 px-5 py-2.5 text-xs text-muted-foreground tabular-nums" data-testid="text-autres-statuts">
          Autres statuts historiques (non comptés ci-dessus) : {nombre.format(autres.total)} {autres.total > 1 ? "conventions" : "convention"} · budget {mad(autres.montantGlobal)} · contribution Région {mad(autres.contributionRegionTotale)}
        </p>
      )}
    </section>
  );
}

const s = (a: Base, b: Base, extra: Base = { total: 0, montantGlobal: 0, contributionRegionTotale: 0 }): SyntheseStatutDashboard => ({
  total: a.total + b.total + extra.total, montantGlobal: a.montantGlobal + b.montantGlobal + extra.montantGlobal,
  contributionRegionTotale: a.contributionRegionTotale + b.contributionRegionTotale + extra.contributionRegionTotale,
  parPeriode: { avant2021: { ...a, parPeriode: undefined as never }, de2021A2026: { ...b, parPeriode: undefined as never } },
});
const DEMO: ResumeAlertes = { parEtape: {
  visees: s({ total: 38, montantGlobal: 412750000.5, contributionRegionTotale: 163420000 }, { total: 71, montantGlobal: 896315420.75, contributionRegionTotale: 387912500.25 }, { total: 3, montantGlobal: 12400000, contributionRegionTotale: 4100000 }),
  enCoursDeVisa: s({ total: 2, montantGlobal: 18600000, contributionRegionTotale: 7250000 }, { total: 14, montantGlobal: 236480000, contributionRegionTotale: 98730000.4 }),
  enCoursDeSignature: s({ total: 0, montantGlobal: 0, contributionRegionTotale: 0 }, { total: 9, montantGlobal: 127935000, contributionRegionTotale: 51174000 }),
  autres: s({ total: 23, montantGlobal: 301870000, contributionRegionTotale: 112640000 }, { total: 4, montantGlobal: 41200000, contributionRegionTotale: 15800000 }),
} };
const ZERO: ResumeAlertes = { parEtape: {
  visees: s({ total: 0, montantGlobal: 0, contributionRegionTotale: 0 }, { total: 0, montantGlobal: 0, contributionRegionTotale: 0 }),
  enCoursDeVisa: s({ total: 0, montantGlobal: 0, contributionRegionTotale: 0 }, { total: 0, montantGlobal: 0, contributionRegionTotale: 0 }),
  enCoursDeSignature: s({ total: 0, montantGlobal: 0, contributionRegionTotale: 0 }, { total: 0, montantGlobal: 0, contributionRegionTotale: 0 }),
  autres: s({ total: 0, montantGlobal: 0, contributionRegionTotale: 0 }, { total: 0, montantGlobal: 0, contributionRegionTotale: 0 }),
} };

export function Updated() {
  const [mode, setMode] = useState<"donnees" | "zero" | "loading" | "absent">("donnees");
  return (
    <div className="ds-root min-h-screen bg-[hsl(var(--background))] p-4 text-[hsl(var(--foreground))] sm:p-6">
      <div className="mb-4 flex flex-wrap gap-1.5 text-xs">
        {(["donnees", "zero", "loading", "absent"] as const).map((m) => (
          <button key={m} type="button" onClick={() => setMode(m)} className={cn("rounded-md border px-2.5 py-1", mode === m ? "bg-primary text-primary-foreground" : "bg-card")}>{m}</button>
        ))}
      </div>
      {mode === "absent" && <p className="text-xs text-muted-foreground">(resume absent : composant rendu null)</p>}
      <DashboardTotals resume={mode === "donnees" ? DEMO : mode === "zero" ? ZERO : undefined} isLoading={mode === "loading"} />
    </div>
  );
}
