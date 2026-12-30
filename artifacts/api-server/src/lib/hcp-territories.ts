import { canonicalTerritoryKey, territoryKey } from "./territory-names.ts";

// Rattachements issus des fiches communales du RGPH 2024 publiées par le HCP
// Souss Massa (pages 199 à 204, communes regroupées par préfecture/province).
// https://www.hcp.ma/region-agadir/Population-legale-region-Souss-Massa-selon-les-resultats-du-Recensement-General-de-la-Population-et-de-l-Habitat-de-2024_a191.html
const HCP_COMMUNES_PAR_TERRITOIRE: Record<string, string> = {
  "Agadir Ida Outanane": "Drargua|Aourir|Agadir|Amskroud|Aqesri|Aziar|Idmine|Imouzzer|Imsouane|Tadrart|Tamri|Taghazout|Tiqqi",
  "Inzegane Ait Melloul": "Ait Melloul|Dcheira El Jihadia|Inzegane|Lqliaa|Temsia|Oulad Dahou",
  "Chtouka Ait Baha": "Ait Amira|Ait Baha|Ait Milk|Ait Mzal|Ait Ouadrim|Aouguenz|Biougra|Ida Ougnidif|Belfaa|Hilala|Inchaden|Oued Essafa|Massa|Imi Imqourn|Sidi Abdallah El Bouchouari|Sidi Ouassay|Sidi Bibi|Sidi Boushab|Targua Ntouchka|Tanalt|Tassegdelt|Tizi Ntakoucht",
  "Taroudannt": "Ahmar Laglalcha|Agadir Melloul|Ahl Tifnoute|Ahl Ramel|Adar|Ait Igas|Ait Iaaza|Ait Makhlouf|Amalou|Ait Abdallah|Aoulouz|Argana|Askaouen|Assads|Arazane|Assaisse|Assaki|Azaghar N'Irs|Azrar|Bigoudine|El Faid|Bounrar|Eddir|El Guerdane|El Koudia El Beida|Freija|Ida Ou Moumen|Ida Ougailal|Ida Ougoummad|Igli|Igoudar Mnabha|Iguidi|Imaouen|Imi N'Tayart|Imilmaiss|Issen|Lakhnafif|Lagfifat|Irherm|Imoulass|Lamhadi|Lamnizla|Lamhara|Machraa El Ain|Nihit|Oualqadi|Oulad Aissa|Oulad Berhil|Oulad Teima|Sidi Abdallah Ou Said|Sidi Ahmed Ou Abdallah|Sidi Ahmed Ou Amar|Ouneine|Ouzioua|Sidi Boaal|Sidi Borja|Sidi Boumoussa|Sidi Dahmane|Sidi Hsaine|Tafingoult|Sidi Ouaaziz|Sidi Moussa Lhamri|Sidi Mzal|Tabia|Talmakante|Tafraouten|Taliouine|Tamaloukte|Talgjount|Taouyalte|Taroudannt|Tassoussfi|Tazemmourt|Tataoute|Tinzart|Tidsi Nissendalene|Tigougua|Tindine|Tiout|Tisrasse|Tisfane|Tizi N'Test|Toubkal|Tizgzaouine|zaouia Sidi Tahar|Toufelaazt|Toughmart|Toumliline|Zagmouzen",
  "Tiznit": "Ait Issafen|Ammelne|Anzi|Ait Ouafqa|Afella Ighir|Arbaa Ait Ahmed|Arbaa Rasmouka|El Maader El Kabir|Arbaa Sahel|Bounaamane|Irigh N'Tahala|Sidi Ahmed Ou Moussa|Reggada|Ida ougoumar|Ouijjane|Sidi Bouabdelli|Tafraout|Tarsouat|Tassrirt|Tafraout El Mouloud|Tighmi|Tnine Aday|Tnine Aglou|Tiznit|Tizoughrane",
  "Tata": "Ait Ouabelli|Akka|Adis|Aguinane|Akka Ighane|Allougoum|Fam El Hisn|Issafen|Ibn Yacoub|Foum Zguid|Kasbat Sidi Abdellah Ben Mbarek|Oum El Guerdane|Tagmoute|Tamanarte|Tata|Tissint|Tizaghte|Tlite|Tizounine|Tigzmerte",
};

function normaliserNom(nom: string): string {
  return nom
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[’‘`]/g, "'")
    .toLocaleLowerCase("fr")
    .trim();
}

function cleTerritoriale(nom: string): string {
  return canonicalTerritoryKey(normaliserNom(nom));
}

function estCommune(nom: string): boolean {
  return /^commune\b/.test(normaliserNom(nom));
}

function estProvinceOuPrefecture(nom: string): boolean {
  return /^(?:province|prefecture)\b/.test(normaliserNom(nom));
}

export function hasCompleteHcpCommuneCoverage(
  territoryName: string,
  selectedCommuneNames: readonly string[],
): boolean {
  const territoryKey = cleTerritoriale(territoryName);
  const officialCommunes = Object.entries(HCP_COMMUNES_PAR_TERRITOIRE)
    .find(([name]) => cleTerritoriale(name) === territoryKey)?.[1]
    ?.split("|");
  if (!officialCommunes?.length) return false;

  const selectedKeys = new Set(selectedCommuneNames.map(cleTerritoriale));
  return officialCommunes.every((name) => selectedKeys.has(cleTerritoriale(name)));
}

/**
 * Complète les rattachements absents avec la nomenclature officielle HCP.
 * Une association explicitement définie dans le référentiel reste prioritaire.
 */
export function ajouterRattachementsHcp<T extends {
  id: number;
  nom: string;
  provincePrefectureId: number | null;
}>(territoires: T[]): T[] {
  const parents = new Map(
    territoires
      .filter((item) => estProvinceOuPrefecture(item.nom))
      .map((item) => [cleTerritoriale(item.nom), item.id]),
  );
  const communesParCle = new Map<string, T[]>();
  for (const commune of territoires.filter((item) => estCommune(item.nom))) {
    const key = cleTerritoriale(commune.nom);
    communesParCle.set(key, [...(communesParCle.get(key) ?? []), commune]);
  }

  const rattachements = new Map<number, number>();
  for (const [nomParent, nomsCommunes] of Object.entries(HCP_COMMUNES_PAR_TERRITOIRE)) {
    const parentId = parents.get(cleTerritoriale(nomParent));
    if (parentId === undefined) continue;
    for (const nomCommune of nomsCommunes.split("|")) {
      const correspondances = communesParCle.get(cleTerritoriale(nomCommune)) ?? [];
      // Si deux graphies coexistent, conserver le rattachement HCP exact sans
      // attribuer arbitrairement les entrées ambiguës.
      const candidates = correspondances.length <= 1 ? correspondances :
        correspondances.filter(entry => territoryKey(entry.nom) === territoryKey(nomCommune));
      if (candidates.length === 1) rattachements.set(candidates[0].id, parentId);
    }
  }

  return territoires.map((item) => ({
    ...item,
    provincePrefectureId: item.provincePrefectureId ?? rattachements.get(item.id) ?? null,
  }));
}
