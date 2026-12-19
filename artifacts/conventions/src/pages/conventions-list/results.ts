import type { ConventionRowPage } from "@workspace/api-client-react";
import type { ResultNavigation } from "./use-convention-filters";

export type ConventionResults = {
  data?: ConventionRowPage;
  isLoading: boolean;
  emptyListMessage: string;
} & Pick<ResultNavigation, "detailHref" | "linkProps">;

export const CLOSED_CONVENTION_STATUSES = ["Arrivée à terme", "Résiliée"];
