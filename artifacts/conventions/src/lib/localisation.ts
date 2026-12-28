import { communesOutsideSelectedParents } from "../../../../lib/convention-domain/src/territoires.ts";
import type { ReferenceData } from "@/hooks/use-reference-data";

export function changeProvinceSelection(
  reference: ReferenceData | undefined,
  selection: string[] | string | null,
  communeNames: string[],
  applyParents: (value: string[] | null) => void,
  applyCommunes: (value: string[]) => void,
  confirmRemoval: (message: string) => boolean = message => window.confirm(message),
) {
  if (!reference) return;
  const parentNames = Array.isArray(selection) ? selection : selection ? [selection] : [];
  const outsideCommunes = communesOutsideSelectedParents(
    reference.maitrisesOuvrage,
    parentNames,
    communeNames,
  );

  if (outsideCommunes.length) {
    const preview = outsideCommunes.slice(0, 5).join(", ") +
      (outsideCommunes.length > 5 ? "…" : "");
    const confirmed = confirmRemoval(
      `Communes hors périmètre ou sans rattachement vérifiable (${outsideCommunes.length})\n` +
      `${preview}\n\nLes retirer et appliquer la nouvelle sélection ?`,
    );
    if (!confirmed) return;
    const removed = new Set(outsideCommunes);
    applyCommunes(communeNames.filter(name => !removed.has(name)));
  }

  applyParents(parentNames.length ? parentNames : null);
}
