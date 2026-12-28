type TerritorialReferenceEntry = {
  id: number;
  nom: string;
  provincePrefectureId: number | null;
};

export function communesOutsideSelectedParents(
  reference: readonly TerritorialReferenceEntry[],
  parentNames: readonly string[],
  communeNames: readonly string[],
): string[] {
  const byName = new Map(reference.map(entry => [entry.nom, entry]));
  const selectedParentIds = new Set(
    parentNames.map(name => byName.get(name.trim())?.id).filter((id): id is number => id !== undefined),
  );

  return communeNames.filter(name => {
    const trimmedName = name.trim();
    if (!trimmedName) return false;
    const parentId = byName.get(trimmedName)?.provincePrefectureId;
    return parentId == null || !selectedParentIds.has(parentId);
  });
}
