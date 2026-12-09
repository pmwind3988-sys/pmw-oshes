/**
 * export.ts — the guardhouse records as a CSV file, and the names the
 * downloads are saved under.
 */
import { csvRow } from "../csv";
import { guardFormula } from "../formResponseCsv";
import type { GateFilter, GuardKind } from "./recordsApi";

/** Byte-order mark: without it Excel reads the file as the local code page and mangles Malay text. */
const UTF8_BOM = String.fromCharCode(0xfeff);
const DATA_URI_RE = /^data:image\//i;

/**
 * Header plus rows as CSV: BOM first, CRLF line ends. A signature picture is
 * written as `Ada`, and a value a visitor typed as a formula stays text.
 */
export function guardhouseCsv(columns: string[], rows: string[][]): string {
  const cell = (value: string) => (DATA_URI_RE.test(value) ? "Ada" : guardFormula(value));
  const lines = [csvRow(columns), ...rows.map((row) => csvRow(row.map(cell)))];
  return `${UTF8_BOM}${lines.join("\r\n")}\r\n`;
}

/** `rekod-kenderaan-f3-2026-12-01-2026-12-04.xlsx`, `rekod-pelawat-semua-….csv`. */
export function exportFileName(kind: GuardKind, gate: GateFilter, from: string, to: string, ext: "xlsx" | "csv"): string {
  const table = kind === "contractor" ? "kenderaan" : "pelawat";
  const where = gate === "all" ? "semua" : gate;
  return `rekod-${table}-${where}-${from}-${to}.${ext}`;
}
