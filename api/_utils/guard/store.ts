import type { DataverseClient } from "./dataverse.js";
import { displayMyt } from "./time.js";
import { formatPlate, gateChoices, purposeLabel, TABLES, type GateKey, type GuardKind } from "./gates.js";

export interface ListRow {
  id: string;
  title: string;
  /** Driver (contractor) or visitor name, for the page's search. */
  name: string;
  subtitle: string;
  time: string;
}

/** One record as Dataverse returns it, with the columns the guard page needs. */
export type Detail = Record<string, unknown>;

export interface GuardStore {
  list(kind: GuardKind, gate: GateKey, sinceIso: string, untilIso?: string): Promise<{ waiting: ListRow[]; inside: ListRow[] }>;
  get(kind: GuardKind, id: string): Promise<{ record: Detail; etag: string } | null>;
  patch(kind: GuardKind, id: string, fields: Record<string, unknown>, etag: string): Promise<void>;
}

/** The columns that say whether the guard section is filled. */
export const GUARD_FILLED_COLUMN: Record<GuardKind, string> = {
  contractor: "cr336_namapengawalbertugas",
  visitor: "cr336_nopass",
};

// The list never selects signatures or phone numbers.
const LIST_SELECT: Record<GuardKind, string[]> = {
  contractor: [
    "cr336_vehiclenumber52ed",
    "cr336_fullname52ed",
    "cr336_companyname52ed",
    "cr336_purposeofvisit",
    "cr336_masakemasukankenderaan",
    "cr336_namapengawalbertugas",
    "cr336_masakeluarkenderaan",
    "createdon",
  ],
  visitor: [
    "cr336_name",
    "cr336_companyname",
    "cr336_purposeofvisiting",
    "cr336_timein",
    "cr336_nopass",
    "cr336_timeout",
    "createdon",
  ],
};

const DETAIL_SELECT: Record<GuardKind, string[]> = {
  contractor: [
    "cr336_fullname52ed",
    "cr336_vehiclenumber52ed",
    "cr336_companyname52ed",
    "cr336_totalemployees52ed",
    "cr336_lokasi",
    "cr336_purposeofvisit",
    "cr336_contactnumber52ed",
    "cr336_email52ed",
    "cr336_address52ed",
    "cr336_driversignature",
    "cr336_masakemasukankenderaan",
    "cr336_namapengawalbertugas",
    "cr336_safetyhelmet",
    "cr336_safetyshoe",
    "cr336_longpants",
    "cr336_guardsign",
    "cr336_nopass",
    "cr336_masakeluarkenderaan",
    "createdon",
  ],
  visitor: [
    "cr336_name",
    "cr336_companyname",
    "cr336_location",
    "cr336_purposeofvisiting",
    "cr336_others",
    "cr336_purposeofvisit",
    "cr336_date",
    "cr336_timein",
    "cr336_signature",
    "cr336_nopass",
    "cr336_timeout",
    "createdon",
  ],
};

/** Most open rows one list request returns. */
export const LIST_LIMIT = 500;

const filled = (v: unknown) => typeof v === "string" ? v.trim() !== "" : v != null;
const text = (v: unknown) => (typeof v === "string" ? v : "");

function toRow(kind: GuardKind, r: Record<string, unknown>): ListRow {
  const t = TABLES[kind];
  const company = text(r[kind === "contractor" ? "cr336_companyname52ed" : "cr336_companyname"]);
  const purpose = purposeLabel(kind, r[kind === "contractor" ? "cr336_purposeofvisit" : "cr336_purposeofvisiting"]);
  const entry = text(r[kind === "contractor" ? "cr336_masakemasukankenderaan" : "cr336_timein"]);
  return {
    id: text(r[t.id]),
    title: kind === "contractor" ? formatPlate(r.cr336_vehiclenumber52ed) : text(r.cr336_name),
    name: text(r[kind === "contractor" ? "cr336_fullname52ed" : "cr336_name"]),
    subtitle: [company, purpose].filter(Boolean).join(" · "),
    time: entry
      ? displayMyt(kind, "entry", entry)
      : displayMyt(kind, "created", text(r.createdon) || null),
  };
}

export function createDataverseGuardStore(client: DataverseClient): GuardStore {
  return {
    async list(kind, gate, sinceIso, untilIso) {
      const t = TABLES[kind];
      const guardCol = GUARD_FILLED_COLUMN[kind];
      const place = gateChoices(kind, gate).map((v) => `${t.location} eq ${v}`).join(" or ");
      // Only open records (guard section empty, or no exit yet), so a week of
      // finished visits cannot use up the row limit.
      const filter =
        `(${place}) and ${t.created} ge ${sinceIso}` +
        (untilIso ? ` and ${t.created} lt ${untilIso}` : "") +
        ` and (${guardCol} eq null or ${t.exit} eq null)`;
      const query =
        `$select=${[t.id, ...LIST_SELECT[kind]].join(",")}` +
        `&$filter=${encodeURIComponent(filter)}` +
        `&$orderby=${t.created} desc&$top=${LIST_LIMIT}`;
      const { body } = await client.get<{ value: Record<string, unknown>[] }>(`/${t.set}?${query}`);
      const waiting: ListRow[] = [];
      const inside: ListRow[] = [];
      for (const r of body.value ?? []) {
        if (!filled(r[guardCol])) waiting.push(toRow(kind, r));
        else if (!filled(r[t.exit])) inside.push(toRow(kind, r));
      }
      return { waiting, inside };
    },

    async get(kind, id) {
      const t = TABLES[kind];
      try {
        const { body, etag } = await client.get<Detail>(
          `/${t.set}(${id})?$select=${DETAIL_SELECT[kind].join(",")}`,
        );
        if (!etag) throw new Error("Dataverse returned no etag");
        return { record: body, etag };
      } catch (err) {
        if (err instanceof Error && err.message.startsWith("Dataverse GET 404")) return null;
        throw err;
      }
    },

    async patch(kind, id, fields, etag) {
      await client.patch(`/${TABLES[kind].set}(${id})`, fields, etag);
    },
  };
}
