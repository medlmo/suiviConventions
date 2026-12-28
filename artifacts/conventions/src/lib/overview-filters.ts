import type { GetOverviewParams } from "@workspace/api-client-react";
import type { Territory } from "@/components/overview/overview-map";

export function filtresDetail(params: GetOverviewParams, territoire: Territory) {
  const commune = territoire.kind === "commune" ? territoire.code : params.commune;
  const province = territoire.kind === "province" ? territoire.code : territoire.code.slice(0, 5);

  if (
    (params.province && params.province !== province) ||
    (params.commune && params.commune !== commune) ||
    (commune && !commune.startsWith(province))
  ) {
    return null;
  }

  return { ...params, province, commune };
}
