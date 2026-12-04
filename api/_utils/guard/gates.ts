export type GuardKind = "contractor" | "visitor";
export type GateKey = "f1f2" | "f3" | "f4" | "corporate";

const GATE_KEYS: readonly GateKey[] = ["f1f2", "f3", "f4", "corporate"];

export const TABLES: Record<
  GuardKind,
  { set: string; id: string; location: string; exit: string; created: "createdon" }
> = {
  contractor: {
    set: "cr336_companyemployeedetails52eds",
    id: "cr336_companyemployeedetails52edid",
    location: "cr336_lokasi",
    exit: "cr336_masakeluarkenderaan",
    created: "createdon",
  },
  visitor: {
    set: "cr336_visitordatas",
    id: "cr336_visitordataid",
    location: "cr336_location",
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
