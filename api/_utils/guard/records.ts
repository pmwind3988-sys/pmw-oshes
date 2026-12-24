import { formatPlate, locationLabel, purposeLabel, TABLES, type GuardKind } from "./gates.js";
import { displayMyt12, guardEntryIso } from "./time.js";

export interface RecordsFetchOptions {
  gates: number[] | "all";
  fromIso: string;
  toIso: string;
  page: number;
  pageSize: number;
  includeSignatures: boolean;
}

type Raw = Record<string, unknown>;

interface ColumnDef {
  header: string;
  attribute: string;
  /** Memo columns holding a PNG data URL. */
  signature?: boolean;
  format(raw: Raw, includeSignatures: boolean): string;
}

const ENTITY: Record<GuardKind, string> = {
  contractor: "cr336_companyemployeedetails52ed",
  visitor: "cr336_visitordata",
};

const str = (v: unknown) => (typeof v === "string" ? v : "");
const plain = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const yesNo = (v: unknown) => (v === true ? "Ya" : "Tidak");

const text = (header: string, attribute: string): ColumnDef => ({
  header,
  attribute,
  format: (r) => plain(r[attribute]),
});

const flag = (header: string, attribute: string): ColumnDef => ({
  header,
  attribute,
  format: (r) => yesNo(r[attribute]),
});

const signature = (header: string, attribute: string): ColumnDef => ({
  header,
  attribute,
  signature: true,
  format: (r, full) => {
    const v = str(r[attribute]);
    if (full) return v;
    return v.trim() ? "Ada" : "Tiada";
  },
});

const when = (kind: GuardKind, header: string, attribute: string, column: "entry" | "exit"): ColumnDef => ({
  header,
  attribute,
  // Entry uses the saved time when the form's is missing or over an hour off (as the guard page does).
  // guardEntryIso is already true UTC, so it is shown like the created time.
  format: (r) =>
    column === "entry"
      ? displayMyt12(kind, "created", guardEntryIso(kind, r[attribute], r.createdon))
      : displayMyt12(kind, column, str(r[attribute]) || null),
});

/** DD/MM/YYYY from the date part of a date-only column; no time-zone shifting. */
function dateOnly(value: unknown): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(str(value));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

/** The visitor's date; when the form's entry time was replaced by the saved time, the date of that time. */
function visitorDate(r: Raw): string {
  const timeIn = Date.parse(str(r.cr336_timein));
  const shown = guardEntryIso("visitor", r.cr336_timein, r.createdon);
  if (shown && !Number.isNaN(timeIn) && Date.parse(shown) !== timeIn) {
    return displayMyt12("visitor", "created", shown).split(" ")[0];
  }
  return dateOnly(r.cr336_date);
}

const DEFS: Record<GuardKind, ColumnDef[]> = {
  contractor: [
    when("contractor", "Masuk", "cr336_masakemasukankenderaan", "entry"),
    when("contractor", "Keluar", "cr336_masakeluarkenderaan", "exit"),
    { header: "Lokasi", attribute: "cr336_lokasi", format: (r) => locationLabel("contractor", r.cr336_lokasi) },
    { header: "No Kenderaan", attribute: "cr336_vehiclenumber52ed", format: (r) => formatPlate(r.cr336_vehiclenumber52ed) },
    text("Nama Penuh", "cr336_fullname52ed"),
    text("Nama Syarikat", "cr336_companyname52ed"),
    text("Jumlah Pekerja", "cr336_totalemployees52ed"),
    {
      header: "Tujuan",
      attribute: "cr336_purposeofvisit",
      format: (r) => purposeLabel("contractor", r.cr336_purposeofvisit),
    },
    text("Tel Pemandu", "cr336_contactnumber52ed"),
    text("Tel Pembantu", "cr336_email52ed"),
    text("No TNB", "cr336_address52ed"),
    text("Pengawal", "cr336_namapengawalbertugas"),
    flag("Helmet", "cr336_safetyhelmet"),
    flag("Shoe", "cr336_safetyshoe"),
    flag("Long Pants", "cr336_longpants"),
    text("No Pelawat", "cr336_nopass"),
    signature("Tandatangan Pemandu", "cr336_driversignature"),
    signature("Tandatangan Pengawal", "cr336_guardsign"),
  ],
  visitor: [
    { header: "Tarikh", attribute: "cr336_date", format: visitorDate },
    when("visitor", "Masuk", "cr336_timein", "entry"),
    when("visitor", "Keluar", "cr336_timeout", "exit"),
    { header: "Lokasi", attribute: "cr336_location", format: (r) => locationLabel("visitor", r.cr336_location) },
    text("Nama", "cr336_name"),
    text("Syarikat", "cr336_companyname"),
    {
      header: "Tujuan",
      attribute: "cr336_purposeofvisiting",
      format: (r) => purposeLabel("visitor", r.cr336_purposeofvisiting),
    },
    text("Lain-lain", "cr336_others"),
    text("No Pas", "cr336_nopass"),
    signature("Tandatangan", "cr336_signature"),
  ],
};

export const RECORD_COLUMNS: Record<GuardKind, string[]> = {
  contractor: DEFS.contractor.map((d) => d.header),
  visitor: DEFS.visitor.map((d) => d.header),
};

/** One Dataverse page as FetchXML: newest first, with the total count. */
export function buildRecordsFetchXml(kind: GuardKind, opts: RecordsFetchOptions): string {
  const t = TABLES[kind];
  const attributes = [
    t.id,
    t.created,
    ...DEFS[kind].filter((d) => opts.includeSignatures || !d.signature).map((d) => d.attribute),
  ];
  const unique = [...new Set(attributes)].map((a) => `<attribute name="${a}"/>`).join("");
  const place =
    opts.gates === "all"
      ? ""
      : `<condition attribute="${t.location}" operator="in">${opts.gates.map((g) => `<value>${g}</value>`).join("")}</condition>`;
  return (
    `<fetch page="${opts.page}" count="${opts.pageSize}" returntotalrecordcount="true">` +
    `<entity name="${ENTITY[kind]}">${unique}` +
    `<filter type="and">${place}` +
    `<condition attribute="${t.created}" operator="ge" value="${opts.fromIso}"/>` +
    `<condition attribute="${t.created}" operator="lt" value="${opts.toIso}"/>` +
    `</filter>` +
    // The id breaks ties so rows created in the same instant never repeat or skip between pages.
    `<order attribute="${t.created}" descending="true"/><order attribute="${t.id}" descending="true"/>` +
    `</entity></fetch>`
  );
}

/** The signature columns of a table (their images are only loaded for the Excel export). */
export function signatureAttributes(kind: GuardKind): string[] {
  return DEFS[kind].filter((d) => d.signature).map((d) => d.attribute);
}

/**
 * Which of these rows have a value in one signature column: returns only ids,
 * so Ada/Tiada can be shown without loading the images.
 */
export function buildSignaturePresenceFetchXml(kind: GuardKind, attribute: string, ids: string[]): string {
  const t = TABLES[kind];
  const values = ids.map((id) => `<value>${id}</value>`).join("");
  return (
    `<fetch count="${ids.length}">` +
    `<entity name="${ENTITY[kind]}"><attribute name="${t.id}"/>` +
    `<filter type="and">` +
    `<condition attribute="${t.id}" operator="in">${values}</condition>` +
    `<condition attribute="${attribute}" operator="not-null"/>` +
    `</filter></entity></fetch>`
  );
}

/** One Dataverse row as the labelled strings the page and the exports show. */
export function mapRecord(kind: GuardKind, raw: Raw, includeSignatures = false): Record<string, string> {
  const row: Record<string, string> = {};
  for (const d of DEFS[kind]) row[d.header] = d.format(raw, includeSignatures);
  return row;
}

const MYT_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_RANGE_DAYS = 92;

function parseDay(v: unknown): number | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== v ? null : t;
}

/**
 * Malaysia dates `from`..`to` (inclusive) as UTC bounds: MYT midnight of `from`
 * up to, not including, MYT midnight of the day after `to`. Null when invalid
 * or longer than `maxDays` (92 by default).
 */
export function mytRange(
  from: unknown,
  to: unknown,
  maxDays = MAX_RANGE_DAYS,
): { fromIso: string; toIso: string } | null {
  const a = parseDay(from);
  const b = parseDay(to);
  if (a === null || b === null || b < a) return null;
  if ((b - a) / DAY_MS + 1 > maxDays) return null;
  return {
    fromIso: new Date(a - MYT_OFFSET_MS).toISOString(),
    toIso: new Date(b + DAY_MS - MYT_OFFSET_MS).toISOString(),
  };
}

const PAGE_SIZES = [25, 50, 100];
export const EXPORT_PAGE_SIZE = 500;
/** Signature exports carry PNGs, so they page small to stay under the 4.5 MB response limit. */
export const SIGNATURE_EXPORT_PAGE_SIZE = 20;

/** Page number and size from the query, or null when not allowed. */
export function parsePaging(
  query: Record<string, unknown>,
): { page: number; pageSize: number; includeSignatures: boolean } | null {
  const exporting = query.export === "1";
  const includeSignatures = query.includeSignatures === "1";
  if (includeSignatures && !exporting) return null;
  const page = Number(query.page ?? 1);
  const pageSize = Number(query.pageSize ?? 50);
  if (!Number.isInteger(page) || page < 1) return null;
  const allowed = exporting ? [EXPORT_PAGE_SIZE, SIGNATURE_EXPORT_PAGE_SIZE] : PAGE_SIZES;
  if (!allowed.includes(pageSize)) return null;
  return { page, pageSize, includeSignatures };
}
