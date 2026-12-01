/**
 * Toolbox Form — the one form with extras the form builder does not offer.
 *
 * The form itself is built and published in the form builder like any other
 * (title "Toolbox Form", no approval layers, public). What this file adds:
 *
 * - The toolbox type is OSHES's choice, not the worker's. Admins keep the types
 *   in the "Toolbox Types" list and mark one active; whatever the browser sends
 *   for `ToolboxType` is replaced with that one before the row is written.
 * - The session's date/time and who conducts it are OSHES's too: they sit on
 *   the active type's row and replace whatever the browser sends.
 * - The required answers are checked here too, so a hand-made request cannot
 *   skip the name, passport / IC, factory or signature.
 *
 * Mirrored in `src/utils/toolbox/config.ts` (names) — keep the two in step.
 */
import { getGraphToken, queryListItems, type GraphListItem } from "./graphClient.js";

export const TOOLBOX_FORM_TITLE = "Toolbox Form";
export const TOOLBOX_TYPES_LIST = "Toolbox Types";
export const TOOLBOX_FACTORIES = ["F1", "F2", "F3", "F4", "F5"] as const;

/** Question names the form must use in the form builder. */
export const TOOLBOX_FIELDS = {
  fullName: "FullName",
  passportIc: "PassportIC",
  factory: "Factory",
  toolboxType: "ToolboxType",
  signature: "Signature",
  sessionAt: "SessionAt",
  conductedBy: "ConductedBy",
} as const;

/** Columns of the responses list before Passport / IC became one answer; still read for old rows. */
export const TOOLBOX_LEGACY_FIELDS = { passportNo: "PassportNo", icNumber: "ICNumber" } as const;

export interface ToolboxType {
  id: string;
  name: string;
  nameMs: string;
  active: boolean;
  sortOrder: number;
  /** ISO instant of the session, or "" when OSHES has not set one. */
  sessionAt: string;
  conductedBy: string;
}

export function isToolboxForm(listTitle: unknown): boolean {
  return typeof listTitle === "string" && listTitle.trim().toLowerCase() === TOOLBOX_FORM_TITLE.toLowerCase();
}

const str = (value: unknown) => (typeof value === "string" ? value.trim() : value == null ? "" : String(value).trim());

function isoOrEmpty(value: unknown): string {
  const text = str(value);
  if (!text) return "";
  const time = Date.parse(text);
  return Number.isNaN(time) ? "" : new Date(time).toISOString();
}

export function toToolboxType(item: GraphListItem): ToolboxType {
  const f = item.fields;
  const order = Number(f.SortOrder);
  return {
    id: item.id,
    name: str(f.Title),
    nameMs: str(f.NameMs),
    active: str(f.Active).toLowerCase() === "yes",
    sortOrder: Number.isFinite(order) ? order : 0,
    sessionAt: isoOrEmpty(f.SessionAt),
    conductedBy: str(f.ConductedBy),
  };
}

/** The single active type, or null when none is set (or the list is missing). */
export function pickActiveType(types: ToolboxType[]): ToolboxType | null {
  const active = types.filter((t) => t.active && t.name);
  if (active.length === 0) return null;
  return [...active].sort((a, b) => a.sortOrder - b.sortOrder)[0];
}

export async function readActiveToolboxType(token?: string): Promise<ToolboxType | null> {
  const graphToken = token ?? (await getGraphToken());
  try {
    const items = await queryListItems(graphToken, TOOLBOX_TYPES_LIST, { top: 200 });
    return pickActiveType(items.map(toToolboxType));
  } catch {
    return null;
  }
}

export type ToolboxCheck = { ok: true } | { ok: false; status: number; error: string };

/**
 * Fix and check a Toolbox Form submission in place. `body` is the answers map
 * the browser sent; the toolbox type is overwritten with the active one.
 */
export function applyToolboxRules(body: Record<string, unknown>, active: ToolboxType | null): ToolboxCheck {
  if (!active) {
    return { ok: false, status: 409, error: "The toolbox form is not ready yet: OSHES has not chosen a toolbox type." };
  }
  body[TOOLBOX_FIELDS.toolboxType] = active.name;
  // Left out rather than blank when unset: an empty date would fail the write.
  if (active.sessionAt) body[TOOLBOX_FIELDS.sessionAt] = active.sessionAt;
  else delete body[TOOLBOX_FIELDS.sessionAt];
  body[TOOLBOX_FIELDS.conductedBy] = active.conductedBy.slice(0, 200);

  const name = str(body[TOOLBOX_FIELDS.fullName]);
  if (!name) return { ok: false, status: 400, error: "Full name is required." };
  body[TOOLBOX_FIELDS.fullName] = name.slice(0, 200);

  const passportIc = str(body[TOOLBOX_FIELDS.passportIc]);
  if (!passportIc) return { ok: false, status: 400, error: "Passport / IC number is required." };
  body[TOOLBOX_FIELDS.passportIc] = passportIc.slice(0, 50);

  const factory = str(body[TOOLBOX_FIELDS.factory]).toUpperCase();
  if (!(TOOLBOX_FACTORIES as readonly string[]).includes(factory)) {
    return { ok: false, status: 400, error: "Choose a factory (F1 to F5)." };
  }
  body[TOOLBOX_FIELDS.factory] = factory;

  const signature = str(body[TOOLBOX_FIELDS.signature]);
  if (!signature.startsWith("data:image/")) return { ok: false, status: 400, error: "A signature is required." };

  for (const key of Object.values(TOOLBOX_LEGACY_FIELDS)) delete body[key];
  return { ok: true };
}

/**
 * The Toolbox Form answers the server writes, whatever version of the
 * questions was published: a form published before a field existed would
 * otherwise have that answer dropped. Kinds match `api/submit-form.ts`.
 */
export const TOOLBOX_SCHEMA_FIELDS: { name: string; kind: "text" | "dateTime" }[] = [
  { name: TOOLBOX_FIELDS.passportIc, kind: "text" },
  { name: TOOLBOX_FIELDS.toolboxType, kind: "text" },
  { name: TOOLBOX_FIELDS.sessionAt, kind: "dateTime" },
  { name: TOOLBOX_FIELDS.conductedBy, kind: "text" },
];
