/**
 * Toolbox Form exports: CSV for other systems, and an Excel workbook laid out
 * as a proper table — header row, filters, columns sized to their contents,
 * rows tall enough for the signature picture.
 */
import { csvRow } from "../csv";
import { formatToolboxDateTime } from "./config";
import type { ToolboxRow } from "./adminStore";

export const TOOLBOX_EXPORT_COLUMNS = [
  "Submitted", "Full name", "Passport / IC no.", "Factory", "Toolbox type", "Date & time", "Conducted by", "Signature",
] as const;

function cells(row: ToolboxRow): string[] {
  return [
    formatToolboxDateTime(row.submittedAt), row.fullName, row.passportIc, row.factory, row.toolboxType,
    row.sessionAt ? formatToolboxDateTime(row.sessionAt) : "", row.conductedBy, row.signatureUrl,
  ];
}

export function toolboxCsv(rows: ToolboxRow[]): string {
  return [csvRow([...TOOLBOX_EXPORT_COLUMNS]), ...rows.map((r) => csvRow(cells(r)))].join("\r\n");
}

/** Column widths in Excel characters: the longest value, within sensible bounds. */
export function columnWidths(rows: ToolboxRow[], signatureWidth = 24): number[] {
  return TOOLBOX_EXPORT_COLUMNS.map((header, i) => {
    if (i === TOOLBOX_EXPORT_COLUMNS.length - 1) return signatureWidth;
    const longest = rows.reduce((max, r) => Math.max(max, cells(r)[i].length), header.length);
    return Math.min(60, Math.max(10, longest + 3));
  });
}

const SIGNATURE_ROW_HEIGHT = 48;
const PLAIN_ROW_HEIGHT = 20;

/**
 * Build the .xlsx. `signatureOf` fetches a row's signature picture; a row
 * whose picture can't be fetched keeps the link instead.
 */
export async function toolboxXlsx(
  rows: ToolboxRow[],
  signatureOf: (row: ToolboxRow) => Promise<ArrayBuffer | null>,
): Promise<Blob> {
  const { default: ExcelJS } = await import("exceljs");
  const book = new ExcelJS.Workbook();
  book.creator = "PMW OSHES";
  book.created = new Date();
  const sheet = book.addWorksheet("Toolbox submissions", { views: [{ state: "frozen", ySplit: 1 }] });

  sheet.addTable({
    name: "ToolboxSubmissions",
    ref: "A1",
    headerRow: true,
    style: { theme: "TableStyleMedium2", showRowStripes: true },
    columns: TOOLBOX_EXPORT_COLUMNS.map((name) => ({ name, filterButton: true })),
    rows: rows.map((r) => [...cells(r).slice(0, -1), ""]),
  });

  columnWidths(rows).forEach((width, i) => { sheet.getColumn(i + 1).width = width; });
  sheet.getRow(1).height = 22;

  const signatureCol = TOOLBOX_EXPORT_COLUMNS.length - 1;
  for (let i = 0; i < rows.length; i += 1) {
    const excelRow = sheet.getRow(i + 2);
    excelRow.alignment = { vertical: "middle", wrapText: true };
    const bytes = rows[i].signatureUrl ? await signatureOf(rows[i]) : null;
    if (bytes) {
      const imageId = book.addImage({ buffer: bytes, extension: "png" });
      sheet.addImage(imageId, {
        tl: { col: signatureCol + 0.1, row: i + 1 + 0.1 },
        ext: { width: 150, height: SIGNATURE_ROW_HEIGHT - 8 },
        editAs: "oneCell",
      });
      excelRow.height = SIGNATURE_ROW_HEIGHT;
    } else {
      excelRow.getCell(signatureCol + 1).value = rows[i].signatureUrl
        ? { text: "Open signature", hyperlink: rows[i].signatureUrl }
        : "";
      excelRow.height = PLAIN_ROW_HEIGHT;
    }
  }

  const buffer = await book.xlsx.writeBuffer();
  return new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
