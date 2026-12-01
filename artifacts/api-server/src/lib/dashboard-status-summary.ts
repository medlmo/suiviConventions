type FinancialSummary = {
  total: number;
  montantGlobal: number;
  contributionRegionTotale: number;
};

type VisaPeriod = "avant2021" | "de2021A2026" | "sansDate" | "apres2026";
type Stage = "visees" | "enCoursDeVisa" | "enCoursDeSignature" | "autres";

type GroupedSummary = {
  statut: string | null;
  periodeVisa: string;
  periodeSession: string;
  nombre: number;
  montantGlobal: string;
  contributionRegionTotale: string;
};

const emptySummary = (): FinancialSummary => ({
  total: 0, montantGlobal: 0, contributionRegionTotale: 0,
});

const emptyPeriods = () => ({
  avant2021: emptySummary(),
  de2021A2026: emptySummary(),
  sansDate: emptySummary(),
  apres2026: emptySummary(),
});

function addSummary(target: FinancialSummary, source: FinancialSummary): void {
  target.total += source.total;
  target.montantGlobal += source.montantGlobal;
  target.contributionRegionTotale += source.contributionRegionTotale;
}

/** Preserve the historical portfolio while separating the pre-visa stages. */
export function summarizeDashboardStatuses(rows: readonly GroupedSummary[]) {
  const stageSummary = () => ({ ...emptySummary(), parPeriode: emptyPeriods() });
  const parEtape = {
    visees: stageSummary(),
    enCoursDeVisa: stageSummary(),
    enCoursDeSignature: stageSummary(),
    autres: stageSummary(),
  };
  const parStatut = { enCours: emptySummary(), arriveesATerme: emptySummary() };
  const parDateVisa = emptyPeriods();
  const montants = emptySummary();

  for (const row of rows) {
    const status = (row.statut ?? "").trim().toLocaleLowerCase("fr")
      .normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/’/g, "'");
    const stage: Stage = status === "en cours de visa"
      ? "enCoursDeVisa"
      : status === "en cours de signature"
        ? "enCoursDeSignature"
        : status === "approuvee par le conseil"
          ? "autres"
          : "visees";
    const values = {
      total: row.nombre,
      montantGlobal: Number(row.montantGlobal),
      contributionRegionTotale: Number(row.contributionRegionTotale),
    };
    addSummary(montants, values);
    addSummary(parEtape[stage], values);
    if (Object.hasOwn(parDateVisa, row.periodeVisa)) {
      addSummary(parDateVisa[row.periodeVisa as VisaPeriod], values);
    }
    const periodeReference = stage === "enCoursDeVisa" || stage === "enCoursDeSignature"
      ? row.periodeSession
      : row.periodeVisa;
    if (Object.hasOwn(parEtape[stage].parPeriode, periodeReference)) {
      addSummary(parEtape[stage].parPeriode[periodeReference as VisaPeriod], values);
    }
    const executionGroup = status === "en cours" || status === "en cours d'execution"
      ? parStatut.enCours
      : status === "arrivee a terme" || status === "arrivees a terme"
        ? parStatut.arriveesATerme
        : undefined;
    if (executionGroup) addSummary(executionGroup, values);
  }
  return { montants, parStatut, parDateVisa, parEtape };
}
