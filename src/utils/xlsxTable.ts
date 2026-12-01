/**
 * xlsxTable.ts — any header + rows grid as an Excel workbook laid out as a
 * proper table: a styled Excel table with filter buttons, a frozen header,
 * every column sized to its contents, text wrapped, rows tall enough for what
 * they hold, and pictures (base64 data URIs) drawn in the cell instead of text.
 */

const MIN_WIDTH = 8;
const MAX_WIDTH = 60;
const LINE_HEIGHT = 15;
const IMAGE_HEIGHT = 60;
const IMAGE_WIDTH = 150;
const MAX_ROW_HEIGHT = 409; // Excel's limit

const DATA_URI_RE = /^data:image\/(png|jpe?g|gif);base64,/i;
const URL_RE = /^https?:\/\/\S+$/i;
const NUMBER_RE = /^-?(0|[1-9]\d*)(\.\d+)?$/;

/** One cell's value as Excel should hold it. Strips the CSV formula guard, which a typed cell does not need. */
export function xlsxValue(raw: string): string | number {
  const text = raw.startsWith("'") && /^'[=+\-@]/.test(raw) ? raw.slice(1) : raw;
  if (NUMBER_RE.test(text) && text.length < 16) return Number(text);
  return text;
}

/** Width in Excel characters: the longest line in the column, within bounds. */
export function columnWidth(header: string, values: string[]): number {
  let longest = header.length;
  for (const value of values) {
    if (DATA_URI_RE.test(value)) { longest = Math.max(longest, 22); continue; }
    for (const line of value.split("\n")) longest = Math.max(longest, line.length);
  }
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, longest + 2));
}

/** Lines a value takes once wrapped at `width` characters. */
function wrappedLines(value: string, width: number): number {
  return value.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / Math.max(1, width - 1))), 0);
}

function tableName(sheetName: string): string {
  const cleaned = sheetName.replace(/[^A-Za-z0-9_]/g, "");
  return /^[A-Za-z_]/.test(cleaned) ? cleaned : `T${cleaned}`;
}

export async function buildXlsxTable(headers: string[], rows: string[][], sheetName = "Records"): Promise<Blob> {
  const { default: ExcelJS } = await import("exceljs");
  const book = new ExcelJS.Workbook();
  book.creator = "PMW OSHES";
  book.created = new Date();
  const sheet = book.addWorksheet(sheetName.slice(0, 31), { views: [{ state: "frozen", ySplit: 1 }] });

  // Excel table headers must be unique and non-blank.
  const seen = new Set<string>();
  const names = headers.map((header, i) => {
    let name = header.trim() || `Column ${i + 1}`;
    let n = 2;
    while (seen.has(name.toLowerCase())) name = `${header} (${n++})`;
    seen.add(name.toLowerCase());
    return name;
  });

  const padded = rows.map((row) => names.map((_, i) => row[i] ?? ""));
  const isPicture = (value: string) => value.split("\n").some((part) => DATA_URI_RE.test(part.trim()));

  sheet.addTable({
    name: tableName(sheetName) || "Records",
    ref: "A1",
    headerRow: true,
    style: { theme: "TableStyleMedium2", showRowStripes: true },
    columns: names.map((name) => ({ name, filterButton: true })),
    rows: padded.length > 0
      ? padded.map((row) => row.map((value) => (isPicture(value) ? "" : xlsxValue(value))))
      : [names.map(() => "")],
  });

  const widths = names.map((name, i) => columnWidth(name, padded.map((row) => row[i])));
  widths.forEach((width, i) => {
    const column = sheet.getColumn(i + 1);
    column.width = width;
    column.alignment = { vertical: "top", wrapText: true };
  });

  const header = sheet.getRow(1);
  header.height = Math.min(MAX_ROW_HEIGHT, Math.max(...names.map((name, i) => wrappedLines(name, widths[i]))) * LINE_HEIGHT + 6);
  header.alignment = { vertical: "middle", wrapText: true };

  padded.forEach((row, r) => {
    const excelRow = sheet.getRow(r + 2);
    let height = LINE_HEIGHT;
    row.forEach((value, c) => {
      if (!value) return;
      const cell = excelRow.getCell(c + 1);
      const parts = value.split("\n").map((part) => part.trim()).filter(Boolean);
      const images = parts.filter((part) => DATA_URI_RE.test(part));
      if (images.length > 0) {
        images.forEach((uri, k) => {
          const extension = (uri.match(DATA_URI_RE)?.[1] ?? "png").toLowerCase().replace("jpg", "jpeg") as "png" | "jpeg" | "gif";
          const imageId = book.addImage({ base64: uri, extension });
          sheet.addImage(imageId, {
            tl: { col: c + 0.05, row: r + 1 + 0.05 + k / images.length },
            ext: { width: Math.min(IMAGE_WIDTH, widths[c] * 7 - 6), height: IMAGE_HEIGHT - 6 },
            editAs: "oneCell",
          });
        });
        if (images.length > 1) sheet.getColumn(c + 1).width = Math.max(widths[c], 24);
        height = Math.max(height, IMAGE_HEIGHT * images.length);
        return;
      }
      if (parts.length === 1 && URL_RE.test(parts[0])) {
        cell.value = { text: parts[0], hyperlink: parts[0] };
        cell.font = { color: { argb: "FF0563C1" }, underline: true };
      }
      height = Math.max(height, wrappedLines(value, widths[c]) * LINE_HEIGHT + 4);
    });
    excelRow.height = Math.min(MAX_ROW_HEIGHT, height);
  });

  const buffer = await book.xlsx.writeBuffer();
  return new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
