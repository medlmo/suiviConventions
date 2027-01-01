import { paymentRate, toBigCents as montantCentimes } from "../../../../lib/convention-domain/src/finances.ts";
import {
  AlignmentType, BorderStyle, Document, Header, HorizontalPositionRelativeFrom, ImageRun,
  Packer, Paragraph, Table, TableCell, TableLayoutType, TableRow, TextRun,
  VerticalAlign, VerticalPositionRelativeFrom, WidthType,
} from "docx";
import papierEntete from "./papier-entete-crsm.jpg";
import type { ConventionApi } from "./conventions-mapper";
import { supportsPhysicalProgress } from "./avancement-physique";
import { isRegionalPartner } from "./situation-versements";
import { hasCompleteHcpCommuneCoverage } from "./hcp-territories";
import type { ReferenceData } from "./reference-data-domain";

const NAVY = "17365D";
const LIGHT = "F3F6FA";
const BLACK = "000000";
const FONT = "Georgia";
const FONT_SIZE = 24;
const TITLE_SIZE = 28;
const VERSEMENT_SIZE = 19;
const NONE = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const RULE = { style: BorderStyle.SINGLE, size: 4, color: "DFE5ED" };
const WIDTH = 9800;
const EMPTY = "Non renseigné";

function dateFr(value?: string | null): string {
  if (!value) return EMPTY;
  const [year, month, day] = value.slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}

function dateGenerationFr(value: Date): string {
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Africa/Casablanca",
  }).format(value);
}

function montant(value?: number | null): string {
  return value == null ? EMPTY : new Intl.NumberFormat("fr-MA", {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(value);
}

function pourcentageContributionRegion(contribution?: number | null, enveloppe?: number | null): string {
  if (contribution == null || enveloppe == null || enveloppe <= 0) return "—";
  const pourcentage = (contribution / enveloppe) * 100;
  const dixiemes = pourcentage * 10;
  const arrondiSuperieur = Math.ceil(
    dixiemes - Number.EPSILON * Math.max(1, Math.abs(dixiemes)),
  ) / 10;
  return `${new Intl.NumberFormat("fr-FR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(arrondiSuperieur)} %`;
}

function formaterCentimes(value: bigint): string {
  const entier = new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 0 }).format(value / 100n);
  return `${entier},${String(value % 100n).padStart(2, "0")}`;
}

function celluleMontage(
  value: string,
  width: number,
  options: { fill?: string; color?: string; bold?: boolean; center?: boolean; compact?: boolean } = {},
): TableCell {
  const retrait = options.compact ? 45 : 100;
  const rtl = /[\u0600-\u06FF]/u.test(value);
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    ...(options.fill ? { shading: { fill: options.fill } } : {}),
    margins: { top: 90, bottom: 80, left: retrait, right: retrait },
    verticalAlign: VerticalAlign.CENTER,
    children: [new Paragraph({
      bidirectional: rtl,
      alignment: rtl ? AlignmentType.RIGHT : options.center ? AlignmentType.CENTER : AlignmentType.LEFT,
      spacing: { before: 0, after: 0, line: 240 },
      children: [new TextRun({
        text: value,
        font: FONT,
        size: options.compact ? VERSEMENT_SIZE : FONT_SIZE,
        bold: options.bold ?? false,
        color: options.color ?? BLACK,
        rightToLeft: rtl,
      })],
    })],
  });
}

function ligneEnteteMontage(columnSpan = 1): TableRow {
  return new TableRow({
    cantSplit: true,
    children: [new TableCell({
      columnSpan,
      shading: { fill: NAVY },
      margins: { top: 110, bottom: 90, left: 140, right: 140 },
      children: [new Paragraph({
        keepNext: true,
        spacing: { after: 0 },
        children: [new TextRun({ text: "VI. MONTAGE FINANCIER (MAD)", font: FONT, bold: true, size: FONT_SIZE, color: "FFFFFF" })],
      })],
    })],
  });
}

function tableauxMontage(convention: ConventionApi): Table[] {
  const suivi = convention.suiviFinancier;
  const annees = [...new Set(suivi?.annees ?? [])].filter(Number.isInteger).sort((a, b) => b - a);
  const lignes = suivi?.lignes ?? [];
  const borders = {
    top: RULE, bottom: RULE, left: RULE, right: RULE,
    insideHorizontal: RULE, insideVertical: RULE,
  };

  if (annees.length === 0 || lignes.length === 0) {
    const message = annees.length === 0
      ? "Aucune année de contribution n'a été renseignée."
      : "Aucun partenaire n'a été ajouté au montage financier.";
    return [new Table({
      width: { size: WIDTH, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      columnWidths: [WIDTH],
      borders,
      rows: [
        ligneEnteteMontage(),
        new TableRow({ cantSplit: true, children: [celluleMontage(message, WIDTH, { fill: LIGHT })] }),
      ],
    })];
  }

  const tableaux: Table[] = [];
  const tailleBloc = 5;
  for (let debut = 0; debut < annees.length; debut += tailleBloc) {
    const anneesBloc = annees.slice(debut, debut + tailleBloc);
    const largeurPartenaire = 3000;
    const largeurAnnee = Math.floor((WIDTH - largeurPartenaire) / anneesBloc.length);
    const largeurs = [largeurPartenaire, ...anneesBloc.map(() => largeurAnnee)];
    largeurs[largeurs.length - 1] = WIDTH - largeurs.slice(0, -1).reduce((total, largeur) => total + largeur, 0);
    const rows: TableRow[] = [];

    if (debut === 0) rows.push(ligneEnteteMontage(anneesBloc.length + 1));
    rows.push(new TableRow({
      cantSplit: true,
      children: [
        celluleMontage("Partenaire", largeurPartenaire, { fill: LIGHT, bold: true }),
        ...anneesBloc.map((annee, index) =>
          celluleMontage(String(annee), largeurs[index + 1]!, { fill: LIGHT, bold: true, center: true })),
      ],
    }));

    for (const ligne of lignes) {
      const contributions = new Map(ligne.contributions.map(({ annee, montant }) => [annee, montant]));
      rows.push(new TableRow({
        cantSplit: true,
        children: [
          celluleMontage(ligne.partenaire, largeurPartenaire),
          ...anneesBloc.map((annee, index) => {
            const value = contributions.get(annee);
            return celluleMontage(
              value === undefined ? "—" : montant(value),
              largeurs[index + 1]!,
              { center: true },
            );
          }),
        ],
      }));
    }

    rows.push(new TableRow({
      cantSplit: true,
      children: [
        celluleMontage("Total général", largeurPartenaire, { fill: LIGHT, bold: true }),
        ...anneesBloc.map((annee, index) => {
          const montants = lignes.flatMap(ligne => {
            const value = ligne.contributions.find(contribution => contribution.annee === annee)?.montant;
            return value === undefined ? [] : [montantCentimes(value)];
          });
          const total = montants.length ? montants.reduce((sum, value) => sum + value, 0n) : null;
          return celluleMontage(
            total === null ? "—" : formaterCentimes(total),
            largeurs[index + 1]!,
            { fill: LIGHT, bold: true, center: true },
          );
        }),
      ],
    }));

    tableaux.push(new Table({
      width: { size: WIDTH, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      columnWidths: largeurs,
      borders,
      rows,
    }));
  }
  return tableaux;
}

function tableauSituationVersements(convention: ConventionApi): Table {
  const lignes = [...(convention.situationVersements ?? [])].sort((a, b) =>
    a.annee - b.annee || a.partenaire.localeCompare(b.partenaire, "fr"));
  // Les sept colonnes doivent tenir entre les bordures du papier à en-tête.
  const largeurs = [750, 1400, 1650, 1300, 1550, 1650, 1500];
  const texteTranche = (valeur: string) => new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 0, after: 0, line: 240 },
    children: [new TextRun({ text: valeur, font: FONT, size: VERSEMENT_SIZE, color: BLACK })],
  });
  const celluleVersement = (valeur: string, largeur: number, options: { fill?: string; bold?: boolean } = {}) =>
    celluleMontage(valeur, largeur, { ...options, center: true, compact: true });
  const borders = {
    top: RULE, bottom: RULE, left: RULE, right: RULE,
    insideHorizontal: RULE, insideVertical: RULE,
  };
  const rows: TableRow[] = [
    new TableRow({
      cantSplit: true,
      children: [new TableCell({
        columnSpan: largeurs.length,
        shading: { fill: NAVY },
        margins: { top: 110, bottom: 90, left: 140, right: 140 },
        children: [new Paragraph({
          keepNext: true,
          spacing: { after: 0 },
          children: [new TextRun({
            text: "VII. SITUATION DES VERSEMENTS DES PARTENAIRES (MAD)",
            font: FONT,
            bold: true,
            size: FONT_SIZE,
            color: "FFFFFF",
          })],
        })],
      })],
    }),
  ];

  if (lignes.length === 0) {
    rows.push(new TableRow({
      cantSplit: true,
      children: [new TableCell({
        columnSpan: largeurs.length,
        shading: { fill: LIGHT },
        margins: { top: 90, bottom: 80, left: 100, right: 100 },
        children: [texte("Aucune situation des versements n'est renseignée.", false, BLACK)],
      })],
    }));
  } else {
    rows.push(new TableRow({
      cantSplit: true,
      children: [
        celluleVersement("Année", largeurs[0]!, { fill: LIGHT, bold: true }),
        celluleVersement("Partenaire", largeurs[1]!, { fill: LIGHT, bold: true }),
        celluleVersement("Contribution du partenaire", largeurs[2]!, { fill: LIGHT, bold: true }),
        celluleVersement("Date de versement", largeurs[3]!, { fill: LIGHT, bold: true }),
        celluleVersement("Montant des tranches", largeurs[4]!, { fill: LIGHT, bold: true }),
        celluleVersement("Total versé", largeurs[5]!, { fill: LIGHT, bold: true }),
        celluleVersement("Taux de versement", largeurs[6]!, { fill: LIGHT, bold: true }),
      ],
    }));

    for (const ligne of lignes) {
      const totalCentimes = ligne.tranches.length
        ? ligne.tranches.reduce((total, tranche) => total + montantCentimes(tranche.montant), 0n)
        : montantCentimes(ligne.montantVerse);
      const contribution = isRegionalPartner(ligne.partenaire)
        ? convention.contributionRegion
        : convention.suiviFinancier?.lignes
          .find((partenaire) => partenaire.partenaire === ligne.partenaire)
          ?.contributions.find((c) => c.annee === ligne.annee)?.montant ?? null;
      const contributionCentimes = contribution === null ? null : montantCentimes(contribution);
      const taux = contributionCentimes === null
        ? "— (contribution non renseignée)"
        : contributionCentimes === 0n
          ? "— (contribution nulle)"
          : `${paymentRate(totalCentimes, contributionCentimes).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %`;
      const dates = ligne.tranches.length > 0
        ? ligne.tranches.map(tranche => texteTranche(dateFr(tranche.dateVersement)))
        : [texteTranche("—")];
      const montantsTranches = ligne.tranches.length > 0
        ? ligne.tranches.map(tranche => texteTranche(montant(tranche.montant)))
        : [texteTranche(totalCentimes > 0n ? "Historique sans détail" : "—")];

      rows.push(new TableRow({
        cantSplit: false,
        children: [
          celluleVersement(String(ligne.annee), largeurs[0]!, { bold: true }),
          celluleVersement(ligne.partenaire, largeurs[1]!),
          celluleVersement(contribution === null ? "—" : montant(contribution), largeurs[2]!),
          new TableCell({
            width: { size: largeurs[3]!, type: WidthType.DXA },
            margins: { top: 90, bottom: 80, left: 45, right: 45 },
            verticalAlign: VerticalAlign.CENTER,
            children: dates,
          }),
          new TableCell({
            width: { size: largeurs[4]!, type: WidthType.DXA },
            margins: { top: 90, bottom: 80, left: 45, right: 45 },
            verticalAlign: VerticalAlign.CENTER,
            children: montantsTranches,
          }),
          celluleVersement(formaterCentimes(totalCentimes), largeurs[5]!, { bold: true }),
          celluleVersement(taux, largeurs[6]!),
        ],
      }));
    }
  }

  return new Table({
    width: { size: WIDTH, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: largeurs,
    borders,
    rows,
  });
}

function tableauAvancementPhysique(convention: ConventionApi): Table[] {
  const historique = [...(convention.avancementPhysiqueHistorique ?? [])].sort((a, b) =>
    a.dateConstat !== b.dateConstat
      ? (a.dateConstat < b.dateConstat ? 1 : -1)
      : (Date.parse(b.enregistreLe) || 0) - (Date.parse(a.enregistreLe) || 0));
  const applicable = supportsPhysicalProgress(convention.nature);

  // Keep archived observations visible after a nature change, while not adding
  // an irrelevant empty section to conventions that never used this tracking.
  if (!applicable && historique.length === 0) return [];

  const largeurs = [1700, 1300, 6800];
  const borders = {
    top: RULE, bottom: RULE, left: RULE, right: RULE,
    insideHorizontal: RULE, insideVertical: RULE,
  };
  const rows: TableRow[] = [
    new TableRow({
      cantSplit: true,
      children: [new TableCell({
        columnSpan: largeurs.length,
        shading: { fill: NAVY },
        margins: { top: 110, bottom: 90, left: 140, right: 140 },
        children: [new Paragraph({
          keepNext: true,
          spacing: { after: 0 },
          children: [new TextRun({
            text: "VIII. AVANCEMENT PHYSIQUE DU PROJET",
            font: FONT,
            bold: true,
            size: FONT_SIZE,
            color: "FFFFFF",
          })],
        })],
      })],
    }),
  ];

  if (!applicable) {
    rows.push(new TableRow({
      cantSplit: true,
      children: [new TableCell({
        columnSpan: largeurs.length,
        shading: { fill: LIGHT },
        margins: { top: 90, bottom: 80, left: 100, right: 100 },
        children: [texte(
          "La nature actuelle du projet ne relève pas du suivi physique ; l’historique conservé est présenté ci-dessous.",
          false,
          BLACK,
        )],
      })],
    }));
  }

  if (historique.length === 0) {
    rows.push(new TableRow({
      cantSplit: true,
      children: [new TableCell({
        columnSpan: largeurs.length,
        margins: { top: 90, bottom: 80, left: 100, right: 100 },
        children: [texte("Aucun avancement physique n'a encore été constaté pour ce projet.", false, BLACK)],
      })],
    }));
  } else {
    rows.push(new TableRow({
      cantSplit: true,
      children: [
        celluleMontage("Date du constat", largeurs[0]!, { fill: LIGHT, bold: true, center: true }),
        celluleMontage("Taux estimé", largeurs[1]!, { fill: LIGHT, bold: true, center: true }),
        celluleMontage("Commentaire", largeurs[2]!, { fill: LIGHT, bold: true }),
      ],
    }));

    for (const constat of historique) {
      rows.push(new TableRow({
        cantSplit: true,
        children: [
          celluleMontage(dateFr(constat.dateConstat), largeurs[0]!, { center: true }),
          celluleMontage(`${constat.taux.toLocaleString("fr-MA", { maximumFractionDigits: 2 })} %`, largeurs[1]!, { center: true, bold: true }),
          celluleMontage(constat.commentaire?.trim() || "—", largeurs[2]!),
        ],
      }));
    }
  }

  return [new Table({
    width: { size: WIDTH, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: largeurs,
    borders,
    rows,
  })];
}

function texte(value: string, bold = false, color = BLACK): Paragraph {
  const rtl = /[\u0600-\u06FF]/u.test(value);
  return new Paragraph({
    bidirectional: rtl,
    alignment: rtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
    spacing: { before: 0, after: 60, line: 260 },
    children: [new TextRun({
      text: value, font: FONT, size: FONT_SIZE, bold, color, rightToLeft: rtl,
    })],
  });
}

function ligne(label: string, value: string | string[] | null | undefined, bold = false): TableRow {
  const values = Array.isArray(value) ? value.filter(Boolean) : value?.trim() ? [value] : [];
  const elements = values.flatMap(item => item.split(/\r?\n/u));
  const afficherPuces = elements.length > 1;
  return new TableRow({
    children: [
      new TableCell({
        width: { size: 2900, type: WidthType.DXA }, shading: { fill: LIGHT },
        margins: { top: 100, bottom: 90, left: 140, right: 140 },
        verticalAlign: VerticalAlign.CENTER, children: [texte(label, true)],
      }),
      new TableCell({
        width: { size: WIDTH - 2900, type: WidthType.DXA },
        margins: { top: 100, bottom: 90, left: 180, right: 180 },
        children: elements.length
          ? elements.map(part => texte(afficherPuces ? `• ${part || " "}` : part || " ", bold))
          : [texte(EMPTY, false, BLACK)],
      }),
    ],
  });
}

function rubrique(label: string): TableRow {
  return new TableRow({
    cantSplit: true,
    children: [new TableCell({
      columnSpan: 2, shading: { fill: NAVY },
      margins: { top: 100, bottom: 80, left: 140, right: 140 },
      children: [new Paragraph({
        keepNext: true, spacing: { after: 40 },
        children: [new TextRun({ text: label, font: FONT, bold: true, size: FONT_SIZE, color: "FFFFFF" })],
      })],
    })],
  });
}

function summarizeTerritoryCoverage(
  convention: ConventionApi,
  reference: ReferenceData,
): { provinces: string[]; communes: string[] } {
  const communes = convention.communes.filter(Boolean);
  const parents = reference.maitrisesOuvrage.filter((entry) => entry.provincePrefectureId === null);
  const collapsedParentIds = new Set<number>();
  const provinces = [...convention.provincesPrefectures];
  const communeSummaries: string[] = [];

  for (const parent of parents) {
    const children = reference.maitrisesOuvrage.filter(
      (entry) => entry.provincePrefectureId === parent.id,
    );
    if (!children.length || !hasCompleteHcpCommuneCoverage(parent.nom, communes)) continue;

    collapsedParentIds.add(parent.id);
    if (!provinces.includes(parent.nom)) provinces.push(parent.nom);
    communeSummaries.push(`Toutes les communes — ${parent.nom}`);
  }

  const visibleCommunes = communes.filter((name) => {
    const matches = reference.maitrisesOuvrage.filter((entry) => entry.nom === name);
    return !matches.length || !matches.every(
      (entry) => entry.provincePrefectureId !== null && collapsedParentIds.has(entry.provincePrefectureId),
    );
  });

  return { provinces, communes: [...communeSummaries, ...visibleCommunes] };
}

/** Génération à la demande : ni données inventées, ni fichier sauvegardé dans la fiche. */
export async function generateTechnicalSheet(
  convention: ConventionApi,
  reference: ReferenceData,
): Promise<Buffer> {
  const dateGeneration = new Date();
  // Le modèle Word réunit en-tête, filigrane, cadre et pied de page sur une seule image.
  // Les dimensions du dessin sont en EMU dans le modèle, en pixels dans docx.
  const emuParPixel = 9525;
  const header = new Header({
    children: [new Paragraph({
      spacing: { before: 0, after: 0 },
      children: [new ImageRun({
        type: "jpg",
        data: Buffer.from(papierEntete, "base64"),
        transformation: { width: 7562089 / emuParPixel, height: 10689336 / emuParPixel },
        floating: {
          horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, offset: 0 },
          verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: 0 },
          behindDocument: true,
          allowOverlap: true,
        },
        altText: {
          name: "Papier à en-tête de la Région Souss Massa",
          title: "Région Souss Massa",
          description: "Royaume du Maroc — Ministère de l’Intérieur — Région Souss Massa — Direction générale des services",
        },
      })],
    })],
  });
  const localization = summarizeTerritoryCoverage(convention, reference);
  const rows = [
    rubrique("I. OBJET DE LA CONVENTION"),
    ligne("Intitulé de la convention (arabe)", convention.nomConvention),
    ligne("Intitulé de la convention (français)", convention.objetConventionFr),
    rubrique("II. IDENTIFICATION"),
    ligne("Session", [
      ...(convention.typeSession ? [`Session ${convention.typeSession.toLocaleLowerCase("fr")}`] : []),
      dateFr(convention.session),
    ]),
    ligne("Objet", convention.nature),
    ligne("Initiateur", convention.initiateur),
    ligne("Secteur", convention.secteur),
    ligne("Compétence", convention.competence),
    ligne("Date de Visa", dateFr(convention.dateVisa)),
    rubrique("III. LOCALISATION"),
    ligne("Préfecture(s) / province(s)", localization.provinces),
    ligne("Commune(s)", localization.communes),
    rubrique("IV. PARTIES PRENANTES"),
    ligne("Partenaires", convention.partenaires),
    ligne("Porteur du projet", convention.porteurProjet),
    ligne("Maîtrise d'ouvrage", convention.maitriseOuvrage),
    ligne("Maîtrise d'ouvrage déléguée", convention.maitriseOuvrageDeleguee),
    rubrique("V. FINANCEMENT"),
    ligne("Enveloppe budgétaire (MAD)", montant(convention.enveloppeBudgetaire)),
    ligne("Contribution de la Région (MAD)", montant(convention.contributionRegion)),
    ligne(
      "Contribution de la Région (%)",
      pourcentageContributionRegion(convention.contributionRegion, convention.enveloppeBudgetaire),
    ),
  ];
  return Packer.toBuffer(new Document({
    creator: "Région Souss Massa", title: `Fiche technique — Convention ${convention.id}`,
    description: "Fiche technique de convention de partenariat",
    styles: { default: { document: { run: { font: FONT, size: FONT_SIZE, color: BLACK, language: { value: "fr-MA", bidirectional: "ar-MA" } } } } },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 },
        margin: { top: 2850, bottom: 1950, left: 1050, right: 1050, header: 708, footer: 708 } } },
      headers: { default: header },
      children: [
        new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 120 }, children: [new TextRun({
          text: "FICHE TECHNIQUE", font: FONT, bold: true, size: TITLE_SIZE, color: BLACK,
        })] }),
        new Paragraph({
          alignment: AlignmentType.RIGHT,
          spacing: { before: 0, after: 160 },
          children: [new TextRun({
            text: `Fiche générée le ${dateGenerationFr(dateGeneration)}`,
            font: FONT,
            size: 17,
            color: "64748B",
          })],
        }),
        new Table({
          width: { size: WIDTH, type: WidthType.DXA },
          layout: TableLayoutType.FIXED, columnWidths: [2900, WIDTH - 2900],
          borders: { top: RULE, bottom: RULE, left: RULE, right: RULE, insideHorizontal: RULE, insideVertical: RULE },
          rows,
        }),
        ...tableauxMontage(convention),
        tableauSituationVersements(convention),
        ...tableauAvancementPhysique(convention),
      ],
    }],
  }));
}
