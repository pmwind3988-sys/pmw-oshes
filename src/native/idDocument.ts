/**
 * "IC / Passport No." questions: one answer, two modes.
 *
 * IC (the default) only takes a well-formed Malaysian MyKad number, written
 * `YYMMDD-PB-###G`. Passport is free text. The mode lives beside the answer
 * under `{name}-IdType`; `collect()` drops that key because no question owns
 * it, so the response list still receives one plain string.
 */

export const ID_TYPE_SUFFIX = "-IdType";
export type IdType = "ic" | "passport";

/** Titles that ask for either document — "IC / Passport No.", "No. kad pengenalan / pasport". */
const IC_WORD = /(^|[^a-z])(ic|nric|mykad|kad pengenalan)([^a-z]|$)/i;
const PASSPORT_WORD = /pas+port/i;

export function looksLikeIdDocumentTitle(title: string): boolean {
  return IC_WORD.test(title) && PASSPORT_WORD.test(title);
}

const FULL_IC = /^\d{6}-?\d{2}-?\d{4}$/;

/** The mode of a stored answer with no mode beside it (older records, remembered answers). */
export function inferIdType(value: unknown, stored?: unknown): IdType {
  if (stored === "ic" || stored === "passport") return stored;
  const text = value == null ? "" : String(value).trim();
  return text === "" || FULL_IC.test(text) ? "ic" : "passport";
}

/** Digits only, at most twelve, dashed as `YYMMDD-PB-####` while typing. */
export function formatIc(input: string): string {
  const d = input.replace(/\D/g, "").slice(0, 12);
  if (d.length <= 6) return d;
  if (d.length <= 8) return `${d.slice(0, 6)}-${d.slice(6)}`;
  return `${d.slice(0, 6)}-${d.slice(6, 8)}-${d.slice(8)}`;
}

/** Place-of-birth codes the National Registration Department never issues. */
const UNUSED_PB = new Set(["00", "17", "18", "19", "20", "69", "70", "73", "80", "81", "94", "95", "96", "97"]);

/** "" when the IC is valid, otherwise what is wrong with it. */
export function icProblem(value: string, today: Date = new Date()): string {
  const d = value.replace(/\D/g, "");
  if (!FULL_IC.test(value.trim()) || d.length !== 12) return "Enter a 12-digit IC number, e.g. 900101-14-5678.";
  const yy = Number(d.slice(0, 2));
  const mm = Number(d.slice(2, 4));
  const dd = Number(d.slice(4, 6));
  const nowYy = today.getFullYear() % 100;
  const year = (yy > nowYy ? 1900 : 2000) + yy;
  const born = new Date(year, mm - 1, dd);
  if (mm < 1 || mm > 12 || born.getMonth() !== mm - 1 || born.getDate() !== dd) {
    return "The first six digits of the IC must be a real birth date (YYMMDD).";
  }
  if (UNUSED_PB.has(d.slice(6, 8))) return "The IC's place-of-birth code (digits 7–8) is not valid.";
  return "";
}
