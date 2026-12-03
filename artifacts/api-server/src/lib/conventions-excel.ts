import ExcelJS from "exceljs";
import type { Writable } from "node:stream";
import { finished } from "node:stream/promises";
import { setImmediate } from "node:timers/promises";
import type { toApiConvention } from "./conventions-mapper";
import type { OpenApiTypes } from "@workspace/api-zod";

export const EXPORT_MAX_ROWS = 5_000;
const EXPORT_MAX_TEXT_BYTES = 32 * 1024 * 1024;
type ConventionExport = ReturnType<typeof toApiConvention>;
type ColonneExport = {
  key: OpenApiTypes.ConventionExportColumnKey;
  titre: string;
  extraire: (convention: ConventionExport) => unknown;
  largeurMin: number;
  largeurMax: number;
  format?: string;
  date?: boolean;
};

export class ExportExcelError extends Error {
  readonly status: number;
  constructor(message: string, status = 413) {
    super(message);
    this.name = "ExportExcelError";
    this.status = status;
  }
}

const colonnes: ColonneExport[] = [
  { key: "nomConvention", titre: "Convention visée", extraire: c => c.nomConvention, largeurMin: 28, largeurMax: 55 },
  { key: "objetConventionFr", titre: "Intitulé de la convention (français)", extraire: c => c.objetConventionFr, largeurMin: 32, largeurMax: 60 },
  { key: "rattachement", titre: "Rattachement", extraire: c => c.rattachement, largeurMin: 18, largeurMax: 38 },
  { key: "responsableProjet", titre: "Responsable du projet", extraire: c => c.responsableProjet, largeurMin: 20, largeurMax: 36 },
  { key: "statutConvention", titre: "Statut de la convention", extraire: c => c.statutConvention, largeurMin: 18, largeurMax: 30 },
  { key: "typeSession", titre: "Type de la session", extraire: c => c.typeSession, largeurMin: 16, largeurMax: 28 },
  { key: "session", titre: "Session", extraire: c => c.session, largeurMin: 12, largeurMax: 24 },
  { key: "dateVisa", titre: "Date de visa", extraire: c => c.dateVisa, largeurMin: 12, largeurMax: 14, date: true, format: "dd/mm/yyyy" },
  { key: "decision", titre: "Décision", extraire: c => c.decision, largeurMin: 18, largeurMax: 40 },
  { key: "competence", titre: "Compétence", extraire: c => c.competence, largeurMin: 18, largeurMax: 32 },
  { key: "nature", titre: "Objet", extraire: c => c.nature, largeurMin: 18, largeurMax: 32 },
  { key: "initiateur", titre: "Initiateur", extraire: c => c.initiateur, largeurMin: 24, largeurMax: 42 },
  { key: "secteur", titre: "Secteur", extraire: c => c.secteur, largeurMin: 20, largeurMax: 55 },
  { key: "enveloppeBudgetaire", titre: "Enveloppe budgétaire (MAD)", extraire: c => c.enveloppeBudgetaire, largeurMin: 20, largeurMax: 24, format: '#,##0.00 "MAD"' },
  { key: "contributionRegion", titre: "Contribution de la Région (MAD)", extraire: c => c.contributionRegion, largeurMin: 22, largeurMax: 26, format: '#,##0.00 "MAD"' },
  { key: "natureFonds", titre: "Nature des fonds", extraire: c => c.natureFonds, largeurMin: 18, largeurMax: 30 },
  { key: "porteurProjet", titre: "Porteur de projet", extraire: c => c.porteurProjet, largeurMin: 20, largeurMax: 36 },
  { key: "maitriseOuvrage", titre: "Maîtrise d'ouvrage", extraire: c => c.maitriseOuvrage.join("; "), largeurMin: 24, largeurMax: 48 },
  { key: "maitriseOuvrageDeleguee", titre: "Maîtrise d'ouvrage déléguée", extraire: c => c.maitriseOuvrageDeleguee.join("; "), largeurMin: 28, largeurMax: 48 },
  { key: "partenaires", titre: "Partenaires", extraire: c => c.partenaires.join("; "), largeurMin: 24, largeurMax: 48 },
  { key: "provincesPrefectures", titre: "Province(s) / préfecture(s)", extraire: c => c.provincesPrefectures.join("; "), largeurMin: 24, largeurMax: 42 },
  { key: "communes", titre: "Commune(s)", extraire: c => c.communes.join("; "), largeurMin: 20, largeurMax: 42 },
  { key: "presidenceComite", titre: "Présidence du comité", extraire: c => c.presidenceComite, largeurMin: 20, largeurMax: 34 },
  { key: "membresComite", titre: "Membres du comité", extraire: c => c.membresComite, largeurMin: 24, largeurMax: 52 },
  { key: "frequenceReunions", titre: "Fréquence des réunions", extraire: c => c.frequenceReunions, largeurMin: 20, largeurMax: 36 },
  { key: "dernierComite", titre: "Dernier comité", extraire: c => c.dernierComite, largeurMin: 14, largeurMax: 16, date: true, format: "dd/mm/yyyy" },
  { key: "dernierComiteNote", titre: "Dernier comité — mention", extraire: c => c.dernierComiteNote, largeurMin: 24, largeurMax: 44 },
  { key: "prochainComite", titre: "Prochain comité", extraire: c => c.prochainComite, largeurMin: 14, largeurMax: 16, date: true, format: "dd/mm/yyyy" },
  { key: "prochaineEcheance", titre: "Prochaine échéance", extraire: c => c.prochaineEcheance, largeurMin: 16, largeurMax: 18, date: true, format: "dd/mm/yyyy" },
  { key: "prochaineEcheanceNote", titre: "Prochaine échéance — mention", extraire: c => c.prochaineEcheanceNote, largeurMin: 26, largeurMax: 44 },
  { key: "alerte", titre: "Statut d'alerte", extraire: c => c.alerte.libelle, largeurMin: 18, largeurMax: 30 },
  { key: "action", titre: "Action à mener", extraire: c => c.alerte.action, largeurMin: 24, largeurMax: 48 },
  { key: "joursRestants", titre: "Jours restants", extraire: c => c.alerte.joursRestants, largeurMin: 14, largeurMax: 18, format: "0" },
  { key: "commentaires", titre: "Commentaires", extraire: c => c.commentaires, largeurMin: 30, largeurMax: 60 },
];

export const conventionExportColumns = colonnes.map(({ key, titre }) => ({ key, label: titre }));

function selectExportColumns(keys?: readonly string[]): ColonneExport[] {
  if (keys === undefined) return colonnes;
  if (keys.length === 0 || new Set(keys).size !== keys.length) {
    throw new ExportExcelError("Choisissez au moins une colonne, sans doublon.", 400);
  }
  return keys.map(key => {
    const column = colonnes.find(column => column.key === key);
    if (!column) throw new ExportExcelError("Une colonne sélectionnée n'est pas disponible.", 400);
    return column;
  });
}

function toExcelDateValue(value: unknown): unknown {
  if (typeof value !== "string") return value ?? null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  const [, year, month, day] = match;
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(Number(year), Number(month) - 1, Number(day));
  if (date.getUTCFullYear() !== Number(year) || date.getUTCMonth() !== Number(month) - 1 || date.getUTCDate() !== Number(day)) return value;
  return date.getTime() / 86_400_000 + 25_569;
}

/**
 * Deux lectures par lots dans le même instantané SQL : mesure des colonnes,
 * puis écriture ligne par ligne. Aucun tableau de toutes les conventions.
 */
export async function generateConventionsExcel(
  loadBatches: () => AsyncIterable<ConventionExport[]>,
  output: Writable,
  signal: AbortSignal,
  columnKeys?: readonly string[],
): Promise<void> {
  const colonnes = selectExportColumns(columnKeys);
  const widths = colonnes.map(c => c.titre.length);
  let rowCount = 0;
  let textBytes = 0;
  for await (const batch of loadBatches()) {
    signal.throwIfAborted();
    for (const convention of batch) {
      if (++rowCount > EXPORT_MAX_ROWS) throw new ExportExcelError("L'export dépasse 5 000 conventions. Précisez les filtres.");
      colonnes.forEach((colonne, index) => {
        const value = colonne.extraire(convention);
        if (value === null || value === undefined) return;
        const text = String(value);
        // Excel ne peut pas stocker davantage dans une cellule. Ne rien tronquer.
        if (text.length > 32_767) throw new ExportExcelError("Un champ dépasse la capacité d'une cellule Excel. Réduisez le périmètre ou corrigez le champ concerné.");
        textBytes += Buffer.byteLength(text, "utf8");
        if (textBytes > EXPORT_MAX_TEXT_BYTES) throw new ExportExcelError("Le volume de texte de cet export est trop important. Précisez les filtres.");
        widths[index] = Math.max(widths[index]!, colonne.date ? 10 : text.length);
      });
    }
  }
  signal.throwIfAborted();
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
    stream: output, useStyles: true, useSharedStrings: false,
  });
  // ExcelJS 4.x n'expose pas d'annulation publique. Archiver.abort() permet
  // d'arrêter aussi la compression en cas de déconnexion ou d'échec disque.
  const archive = (workbook as unknown as {
    zip: { abort(): void; on(event: "error", listener: (error: Error) => void): void };
  }).zip;
  let streamError: Error | undefined;
  const cancel = () => { archive.abort(); output.destroy(); };
  const fail = (error: Error) => { streamError = error; cancel(); };
  output.on("error", fail);
  archive.on("error", fail);
  signal.addEventListener("abort", cancel, { once: true });
  const completed = finished(output);
  void completed.catch(() => {}); // Observé pendant commit et dans finally.
  try {
    workbook.creator = "Suivi des conventions — Région Souss Massa";
    workbook.subject = "Export filtré des conventions";
    const sheet = workbook.addWorksheet("Conventions", {
      views: [{ state: "frozen", ySplit: 1, showGridLines: false }],
    });
    sheet.columns = colonnes.map((colonne, index) => ({
      header: colonne.titre, key: colonne.titre,
      width: Math.max(colonne.largeurMin, Math.min(colonne.largeurMax, widths[index]! + 2)),
      style: {
        ...(colonne.format ? { numFmt: colonne.format } : {}),
        alignment: { vertical: "top", wrapText: true },
      },
    }));
    const header = sheet.getRow(1);
    header.height = 34;
    header.eachCell(cell => {
      cell.font = { name: "Aptos", bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF17365D" } };
      cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    });
    header.commit();
    let rowNumber = 1;
    for await (const batch of loadBatches()) {
      signal.throwIfAborted();
      if (streamError) throw streamError;
      for (const convention of batch) {
        const row = sheet.addRow(colonnes.map(colonne => {
          const value = colonne.extraire(convention);
          return colonne.date ? toExcelDateValue(value) : value ?? null;
        }));
        rowNumber++;
        row.eachCell(cell => {
          cell.alignment = { vertical: "top", wrapText: true };
          if (rowNumber % 2 === 0) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3F6FA" } };
        });
        row.commit();
      }
      // Laisser le compresseur vider ses buffers entre les lots.
      await setImmediate(undefined, { signal });
    }
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: rowNumber, column: colonnes.length } };
    sheet.commit();
    await Promise.all([workbook.commit(), completed]);
    signal.throwIfAborted();
    if (streamError) throw streamError;
  } catch (error) {
    cancel();
    throw error;
  } finally {
    signal.removeEventListener("abort", cancel);
    await completed.catch(() => {});
    output.removeListener("error", fail);
  }
}
