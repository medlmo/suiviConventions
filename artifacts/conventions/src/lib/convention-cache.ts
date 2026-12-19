import type { QueryClient } from "@tanstack/react-query";
import {
  getGetResumeAlertesQueryKey,
  getListAlertesQueryKey,
  getListConventionsQueryKey,
  getListConventionRowsQueryKey,
  getGetAgendaQueryKey,
  getGetOptionsFiltresQueryKey,
} from "@workspace/api-client-react";

export function invalidateConventionViews(client: QueryClient) {
  for (const queryKey of [
    getGetResumeAlertesQueryKey(),
    getListAlertesQueryKey(),
    getListConventionsQueryKey(),
    getListConventionRowsQueryKey(),
    getGetAgendaQueryKey(),
    getGetOptionsFiltresQueryKey(),
  ]) {
    void client.invalidateQueries({ queryKey });
  }
}
