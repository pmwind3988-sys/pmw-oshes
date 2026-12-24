import { formatPlate, purposeLabel, purposesMatching, TABLES, type GuardKind } from "./gates.js";
import { GUARD_FILLED_COLUMN } from "./store.js";
import { displayMyt } from "./time.js";

/** Where a record stands, as the guard page shows it. */
export type GuardStatus = "waiting" | "inside" | "out";

export const ALL_PAGE_SIZES = [10, 25, 50];
export const MAX_SEARCH = 50;

export interface AllRecordsOptions {
  gates: number[];
  page: number;
  pageSize: number;
  /** Matches the vehicle number or driver name (contractor) or the visitor name, the company or the purpose. */
  search: string;
  status: GuardStatus | "";
  fromIso?: string;
  toIso?: string;
}

const ENTITY: Record<GuardKind, string> = {
  contractor: "cr336_companyemployeedetails52ed",
  visitor: "cr336_visitordata",
};

// Never signatures or phone numbers.
const COLUMNS: Record<GuardKind, string[]> = {
  contractor: [
    "cr336_vehiclenumber52ed",
    "cr336_fullname52ed",
    "cr336_companyname52ed",
    "cr336_purposeofvisit",
    "cr336_masakemasukankenderaan",
    "cr336_namapengawalbertugas",
    "cr336_nopass",
    "cr336_masakeluarkenderaan",
  ],
  visitor: [
    "cr336_name",
    "cr336_companyname",
    "cr336_purposeofvisiting",
    "cr336_timein",
    "cr336_nopass",
    "cr336_timeout",
  ],
};

const SEARCH_COLUMNS: Record<GuardKind, string[]> = {
  contractor: ["cr336_vehiclenumber52ed", "cr336_fullname52ed", "cr336_companyname52ed"],
  visitor: ["cr336_name", "cr336_companyname"],
};

const PURPOSE_COLUMN: Record<GuardKind, string> = {
  contractor: "cr336_purposeofvisit",
  visitor: "cr336_purposeofvisiting",
};

function xmlEscape(s: string): string {
  return s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);
}

/** A `like` pattern that matches the text anywhere; the like wildcards in it are taken literally. */
export function likeContains(text: string): string {
  return `%${xmlEscape(text.replace(/[[%_]/g, (c) => `[${c}]`))}%`;
}

/** Rows where a searched column contains the text, or the purpose's label does (stored as a choice number). */
function searchFilter(kind: GuardKind, search: string): string {
  if (!search) return "";
  const columns = SEARCH_COLUMNS[kind]
    .map((a) => `<condition attribute="${a}" operator="like" value="${likeContains(search)}"/>`)
    .join("");
  const values = purposesMatching(kind, search).map((v) => `<value>${v}</value>`).join("");
  const purpose = values && `<condition attribute="${PURPOSE_COLUMN[kind]}" operator="in">${values}</condition>`;
  return `<filter type="or">${columns}${purpose}</filter>`;
}

function statusFilter(kind: GuardKind, status: GuardStatus | ""): string {
  const guard = GUARD_FILLED_COLUMN[kind];
  const exit = TABLES[kind].exit;
  if (status === "waiting") return `<condition attribute="${guard}" operator="null"/>`;
  if (status === "inside") {
    return `<condition attribute="${guard}" operator="not-null"/><condition attribute="${exit}" operator="null"/>`;
  }
  if (status === "out") {
    return `<condition attribute="${guard}" operator="not-null"/><condition attribute="${exit}" operator="not-null"/>`;
  }
  return "";
}

/** One page of a gate's records, newest first, with the total count. */
export function buildAllRecordsFetchXml(kind: GuardKind, opts: AllRecordsOptions): string {
  const t = TABLES[kind];
  const attrs = [t.id, t.created, ...COLUMNS[kind]].map((a) => `<attribute name="${a}"/>`).join("");
  const gates = opts.gates.map((g) => `<value>${g}</value>`).join("");
  const range =
    (opts.fromIso ? `<condition attribute="${t.created}" operator="ge" value="${opts.fromIso}"/>` : "") +
    (opts.toIso ? `<condition attribute="${t.created}" operator="lt" value="${opts.toIso}"/>` : "");
  return (
    `<fetch page="${opts.page}" count="${opts.pageSize}" returntotalrecordcount="true">` +
    `<entity name="${ENTITY[kind]}">${attrs}` +
    `<filter type="and">` +
    `<condition attribute="${t.location}" operator="in">${gates}</condition>` +
    range +
    statusFilter(kind, opts.status) +
    searchFilter(kind, opts.search) +
    `</filter>` +
    // The id breaks ties so rows created in the same instant never repeat or skip between pages.
    `<order attribute="${t.created}" descending="true"/><order attribute="${t.id}" descending="true"/>` +
    `</entity></fetch>`
  );
}

const text = (v: unknown) => (typeof v === "string" ? v : "");
const filled = (v: unknown) => (typeof v === "string" ? v.trim() !== "" : v != null);

export function statusOf(kind: GuardKind, r: Record<string, unknown>): GuardStatus {
  if (!filled(r[GUARD_FILLED_COLUMN[kind]])) return "waiting";
  return filled(r[TABLES[kind].exit]) ? "out" : "inside";
}

export interface AllRow {
  id: string;
  title: string;
  name: string;
  subtitle: string;
  entry: string;
  exit: string;
  pass: string;
  status: GuardStatus;
}

export function mapAllRow(kind: GuardKind, r: Record<string, unknown>): AllRow {
  const c = kind === "contractor";
  const entry = text(r[c ? "cr336_masakemasukankenderaan" : "cr336_timein"]);
  const company = text(r[c ? "cr336_companyname52ed" : "cr336_companyname"]);
  const purpose = purposeLabel(kind, r[c ? "cr336_purposeofvisit" : "cr336_purposeofvisiting"]);
  return {
    id: text(r[TABLES[kind].id]),
    title: c ? formatPlate(r.cr336_vehiclenumber52ed) : text(r.cr336_name),
    name: text(r[c ? "cr336_fullname52ed" : "cr336_name"]),
    subtitle: [company, purpose].filter(Boolean).join(" · "),
    entry: entry ? displayMyt(kind, "entry", entry) : displayMyt(kind, "created", text(r.createdon) || null),
    exit: displayMyt(kind, "exit", text(r[TABLES[kind].exit]) || null),
    pass: text(r.cr336_nopass),
    status: statusOf(kind, r),
  };
}
