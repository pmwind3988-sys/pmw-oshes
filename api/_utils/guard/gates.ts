export type GuardKind = "contractor" | "visitor";
export type GateKey = "f1f2" | "f3" | "f4" | "corporate";

const GATE_KEYS: readonly GateKey[] = ["f1f2", "f3", "f4", "corporate"];

export const TABLES: Record<
  GuardKind,
  { set: string; id: string; location: string; entry: string; exit: string; created: "createdon" }
> = {
  contractor: {
    set: "cr336_companyemployeedetails52eds",
    id: "cr336_companyemployeedetails52edid",
    location: "cr336_lokasi",
    entry: "cr336_masakemasukankenderaan",
    exit: "cr336_masakeluarkenderaan",
    created: "createdon",
  },
  visitor: {
    set: "cr336_visitordatas",
    id: "cr336_visitordataid",
    location: "cr336_location",
    entry: "cr336_timein",
    exit: "cr336_timeout",
    created: "createdon",
  },
};

const GATE_CHOICES: Record<GuardKind, Record<GateKey, number[]>> = {
  contractor: {
    f1f2: [471810000, 471810001],
    f3: [471810002],
    f4: [471810003],
    corporate: [471810004],
  },
  visitor: {
    f1f2: [471810000, 471810001, 471810004],
    f3: [471810002],
    f4: [471810003],
    corporate: [471810005],
  },
};

export function isGateKey(v: unknown): v is GateKey {
  return typeof v === "string" && (GATE_KEYS as readonly string[]).includes(v);
}

export function gateChoices(kind: GuardKind, gate: GateKey): number[] {
  return [...GATE_CHOICES[kind][gate]];
}

/** Choice labels for each table's purpose-of-visit column (contractor `cr336_purposeofvisit`, visitor `cr336_purposeofvisiting`). */
export const PURPOSE_LABELS: Record<GuardKind, Record<number, string>> = {
  contractor: {
    471810000: "Loading Pole",
    471810001: "Cement",
    471810002: "Sand & Chipping",
    471810003: "Store",
    471810004: "Maintenance",
    471810005: "Scrap & Garbage",
    471810006: "Lain-Lain Tugasan",
    471810007: "Construction Works",
  },
  visitor: {
    471810000: "Meeting",
    471810001: "Training",
    471810002: "Service visit",
    471810003: "Interview",
    471810004: "Others",
    471810005: "TNB FAT",
  },
};

export function purposeLabel(kind: GuardKind, value: unknown): string {
  return typeof value === "number" ? (PURPOSE_LABELS[kind][value] ?? "") : "";
}

/** Purpose choices whose label contains the text, ignoring case and spaces. */
export function purposesMatching(kind: GuardKind, search: string): number[] {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, "");
  const q = norm(search);
  if (!q) return [];
  return Object.entries(PURPOSE_LABELS[kind])
    .filter(([, label]) => norm(label).includes(q))
    .map(([value]) => Number(value));
}

/** Choice labels for each table's location column (contractor `cr336_lokasi`, visitor `cr336_location`). */
export const LOCATION_LABELS: Record<GuardKind, Record<number, string>> = {
  contractor: {
    471810000: "F1",
    471810001: "F2",
    471810002: "F3",
    471810003: "F4",
    471810004: "Corporate",
  },
  visitor: {
    471810000: "F1",
    471810001: "F2",
    471810002: "F3",
    471810003: "F4",
    471810004: "Office",
    471810005: "PMW Corporate",
  },
};

export function locationLabel(kind: GuardKind, value: unknown): string {
  return typeof value === "number" ? (LOCATION_LABELS[kind][value] ?? "") : "";
}

/**
 * A vehicle plate in the usual Malaysian look: letters, digits and any trailing
 * letters split by single spaces, upper case ("wxy1234" → "WXY 1234",
 * "b-123a" → "B 123 A"). Anything else is only trimmed, upper-cased and has its
 * spaces collapsed. For display only; the stored value is left as typed.
 */
export function formatPlate(value: unknown): string {
  if (typeof value !== "string") return "";
  const tidy = value.trim().toUpperCase().replace(/\s+/g, " ");
  const m = /^([A-Z]+)(\d{1,4})([A-Z]{0,2})$/.exec(tidy.replace(/[\s-]/g, ""));
  return m ? [m[1], m[2], m[3]].filter(Boolean).join(" ") : tidy;
}
