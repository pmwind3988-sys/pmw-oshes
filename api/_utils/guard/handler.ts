import { logError } from "../logger.js";
import { ALL_PAGE_SIZES, buildAllRecordsFetchXml, mapAllRow, MAX_SEARCH, statusOf, type GuardStatus } from "./all.js";
import { DataverseConflict, failureInfo, type DataverseClient } from "./dataverse.js";
import { formatPlate, gateChoices, isGateKey, purposeLabel, TABLES, type GateKey, type GuardKind } from "./gates.js";
import {
  checkPassword,
  clearedCookie,
  issueSession,
  readSession,
  sessionCookie,
  type createLoginBrake,
} from "./session.js";
import {
  buildRecordsFetchXml,
  buildSignaturePresenceFetchXml,
  mapRecord,
  mytRange,
  parsePaging,
  RECORD_COLUMNS,
  signatureAttributes,
} from "./records.js";
import { GUARD_FILLED_COLUMN, type Detail, type GuardStore } from "./store.js";
import { exitValueFor, GUARD_LOOKBACK_DAYS, guardEntryIso, guardWindowStart, mytLocalToDate, mytToday, realTimeOfExit } from "./time.js";

export interface GuardRequest {
  method: string;
  query: Record<string, string>;
  body: unknown;
  cookie?: string;
  /** The `Authorization` header: the supervisor's delegated SharePoint token as `Bearer <token>`. */
  authorization?: string;
  ip: string;
}

export interface GuardDeps {
  store: GuardStore;
  /** Dataverse access for the supervisor `records` action. */
  dataverse: DataverseClient;
  /** Whether the delegated token belongs to a member of any of the groups. */
  isMember: (accessToken: string, groups: string[]) => Promise<boolean>;
  password: string;
  secret: string;
  brake: ReturnType<typeof createLoginBrake>;
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
}

export interface GuardResponse {
  status: number;
  body: object;
  setCookie?: string;
}

const WINDOW_MS = 24 * 60 * 60 * 1000;
const UNDO_MS = 120_000;
const MAX_TEXT = 100;
const MAX_SIGNATURE = 200_000;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PNG_DATA_URL = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;

const fail = (status: number, error: string): GuardResponse => ({ status, body: { error } });
const conflict = () => fail(409, "Sudah dikemas kini oleh peranti lain.");
const bad = () => fail(400, "Permintaan tidak sah.");

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const trimmed = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const isFilled = (v: unknown) => (typeof v === "string" ? v.trim() !== "" : v != null);

const purposeColumn = (kind: GuardKind) =>
  kind === "contractor" ? "cr336_purposeofvisit" : "cr336_purposeofvisiting";

function isFailure(v: Record<string, unknown> | GuardResponse): v is GuardResponse {
  return typeof v.status === "number" && "body" in v;
}

/** The columns the guard may write, or a 400 naming what was refused. Unknown input fields are dropped. */
function guardFields(kind: GuardKind, body: Record<string, unknown>): Record<string, unknown> | GuardResponse {
  const rawPass = body.pass ?? "";
  if (typeof rawPass !== "string" || rawPass.trim().length > MAX_TEXT) return fail(400, "No. pass tidak sah.");
  const pass = rawPass.trim();

  if (kind === "visitor") {
    if (!pass) return fail(400, "No. pass diperlukan.");
    return { cr336_nopass: pass };
  }

  const name = trimmed(body.guardName);
  if (!name) return fail(400, "Nama pengawal diperlukan.");
  if (name.length > MAX_TEXT) return fail(400, "Nama pengawal terlalu panjang.");

  if (body.helmet !== true && body.shoe !== true && body.longPants !== true) {
    return fail(400, "Tandakan sekurang-kurangnya satu PPE.");
  }
  const fields: Record<string, unknown> = {
    cr336_namapengawalbertugas: name,
    cr336_safetyhelmet: body.helmet === true,
    cr336_safetyshoe: body.shoe === true,
    cr336_longpants: body.longPants === true,
    cr336_nopass: pass || null,
  };
  const sig = body.signature;
  if (sig === undefined || sig === null || sig === "") return fail(400, "Tandatangan pengawal diperlukan.");
  if (typeof sig !== "string" || sig.length > MAX_SIGNATURE || !PNG_DATA_URL.test(sig)) {
    return fail(400, "Tandatangan tidak sah.");
  }
  fields.cr336_guardsign = sig;
  return fields;
}

function inGate(kind: GuardKind, gate: GateKey, record: Detail): boolean {
  const loc = record[TABLES[kind].location];
  return typeof loc === "number" && gateChoices(kind, gate).includes(loc);
}

/** Records the guard page can change: in the gate and inside the look-back window. */
function inGateAndWindow(kind: GuardKind, gate: GateKey, record: Detail, now: Date): boolean {
  const t = TABLES[kind];
  if (!inGate(kind, gate, record)) return false;
  const created = typeof record[t.created] === "string" ? new Date(record[t.created] as string).getTime() : NaN;
  return !Number.isNaN(created) && created >= guardWindowStart(now).getTime();
}

/**
 * The list's created-time bounds. No dates: the last 24 hours. With `from`/`to`
 * (Malaysia YYYY-MM-DD, both or neither): those whole days, which must fall in
 * the look-back window and not after today. Null when refused.
 */
function listRange(from: unknown, to: unknown, now: Date): { sinceIso: string; untilIso?: string } | null {
  const noFrom = from === undefined || from === "";
  const noTo = to === undefined || to === "";
  if (noFrom && noTo) return { sinceIso: new Date(now.getTime() - WINDOW_MS).toISOString() };
  if (noFrom || noTo) return null;
  if (typeof to !== "string" || to > mytToday(now)) return null;
  const range = mytRange(from, to);
  if (!range || new Date(range.fromIso).getTime() < guardWindowStart(now).getTime()) return null;
  return { sinceIso: range.fromIso, untilIso: range.toIso };
}

export async function handleGuard(req: GuardRequest, deps: GuardDeps): Promise<GuardResponse> {
  const body = isRecord(req.body) ? req.body : {};
  const action = String(req.query.action ?? body.action ?? "");
  try {
    return await dispatch(action, req, body, deps);
  } catch (err) {
    // Never log or return err.message: Dataverse errors can echo personal data.
    if (err instanceof DataverseConflict) return conflict();
    logError("guard", "guard request failed", undefined, { action, status: 500, ...failureInfo(err) });
    return fail(500, "Ralat pelayan.");
  }
}

async function dispatch(
  action: string,
  req: GuardRequest,
  body: Record<string, unknown>,
  deps: GuardDeps,
): Promise<GuardResponse> {
  const now = deps.now();

  if (action === "login") {
    if (req.method !== "POST") return fail(405, "Kaedah tidak dibenarkan.");
    if (deps.brake.blocked(req.ip, now.getTime())) {
      return fail(429, "Terlalu banyak percubaan. Cuba lagi sebentar.");
    }
    const given = typeof body.password === "string" ? body.password : "";
    if (!checkPassword(given, deps.password)) {
      deps.brake.fail(req.ip, now.getTime());
      await deps.sleep(1000);
      return fail(401, "Kata laluan salah.");
    }
    deps.brake.succeed(req.ip);
    return {
      status: 200,
      body: { ok: true },
      setCookie: sessionCookie(issueSession(deps.secret, deps.password, now)),
    };
  }

  if (action === "records") return records(req, deps);

  if (!readSession(req.cookie, deps.secret, deps.password, now)) return fail(401, "Sila log masuk.");

  if (action === "logout") {
    if (req.method !== "POST") return fail(405, "Kaedah tidak dibenarkan.");
    return { status: 200, body: { ok: true }, setCookie: clearedCookie() };
  }

  const isRead = action === "list" || action === "get" || action === "all";
  const isWrite = action === "guard" || action === "exit" || action === "undo-exit";
  if (!isRead && !isWrite) return bad();
  if (req.method !== (isRead ? "GET" : "POST")) return fail(405, "Kaedah tidak dibenarkan.");

  const src: Record<string, unknown> = isRead ? req.query : body;
  const kind = src.kind;
  const gate = src.gate;
  if (kind !== "contractor" && kind !== "visitor") return bad();
  if (!isGateKey(gate)) return bad();

  if (action === "list") {
    const range = listRange(src.from, src.to, now);
    if (!range) return fail(400, `Julat tarikh tidak sah (hanya ${GUARD_LOOKBACK_DAYS} hari terakhir).`);
    const lists = await deps.store.list(kind, gate, range.sinceIso, range.untilIso);
    return {
      status: 200,
      body: { ...lists, today: mytToday(now), earliest: mytToday(guardWindowStart(now)) },
    };
  }

  if (action === "all") return allRecords(kind, gate, req.query, deps);

  const id = src.id;
  if (typeof id !== "string" || !GUID.test(id)) return bad();

  // Check the request's own fields before reading Dataverse.
  let fields: Record<string, unknown> = {};
  let chosenExit: Date | null = null;
  if (action === "guard") {
    const checked = guardFields(kind, body);
    if (isFailure(checked)) return checked;
    fields = checked;
  }
  if (action === "guard" || action === "exit") {
    if (body.exitAt !== undefined) {
      chosenExit = mytLocalToDate(body.exitAt);
      if (!chosenExit) return fail(400, "Masa keluar tidak sah.");
    }
  }
  let undoAt = 0;
  if (action === "undo-exit") {
    const t = typeof body.at === "string" ? new Date(body.at).getTime() : NaN;
    if (Number.isNaN(t)) return bad();
    undoAt = Math.floor(t / 1000); // whole seconds: Dataverse stores no fractions
  }

  const found = await deps.store.get(kind, id);
  // Any record of the gate can be read (the all-records list opens old ones);
  // only those inside the look-back window can be changed.
  if (!found || !inGate(kind, gate, found.record)) return fail(404, "Rekod tidak dijumpai.");
  const { record, etag } = found;
  const exitColumn = TABLES[kind].exit;
  const editable = inGateAndWindow(kind, gate, record, now);

  if (action === "get") {
    const clean: Detail = {};
    for (const [k, v] of Object.entries(record)) if (!k.startsWith("@")) clean[k] = v;
    clean.entryAt = guardEntryIso(kind, record[TABLES[kind].entry], record[TABLES[kind].created]);
    clean.purposeLabel = purposeLabel(kind, record[purposeColumn(kind)]);
    if (kind === "contractor") clean.cr336_vehiclenumber52ed = formatPlate(record.cr336_vehiclenumber52ed);
    return { status: 200, body: { record: clean, status: statusOf(kind, record), editable } };
  }

  if (!editable) return fail(404, "Rekod tidak dijumpai.");

  if (action === "guard") {
    if (isFilled(record[GUARD_FILLED_COLUMN[kind]])) return conflict();
    // "Hantar & rekod masa keluar" (now) or "Hantar & pilih masa keluar" (a chosen
    // time): the guard section and the exit time in one write.
    if (body.exitNow === true || chosenExit) {
      if (isFilled(record[exitColumn])) return conflict();
      const badTime = chosenExitError(chosenExit, record[TABLES[kind].created], now);
      if (badTime) return badTime;
      const at = exitValueFor(kind, chosenExit ?? now);
      await deps.store.patch(kind, id, { ...fields, [exitColumn]: at }, etag);
      return { status: 200, body: { ok: true, at, chosen: !!chosenExit } };
    }
    await deps.store.patch(kind, id, fields, etag);
    return { status: 200, body: { ok: true } };
  }

  if (action === "exit") {
    if (isFilled(record[exitColumn])) return conflict();
    const badTime = chosenExitError(chosenExit, record[TABLES[kind].created], now);
    if (badTime) return badTime;
    const at = exitValueFor(kind, chosenExit ?? now);
    await deps.store.patch(kind, id, { [exitColumn]: at }, etag);
    return { status: 200, body: chosenExit ? { at, chosen: true } : { at } };
  }

  // undo-exit: only the exit this device just made, and only for two minutes.
  const stored = record[exitColumn];
  if (typeof stored !== "string" || Math.floor(new Date(stored).getTime() / 1000) !== undoAt) return conflict();
  if (now.getTime() - realTimeOfExit(kind, stored).getTime() > UNDO_MS) return conflict();
  await deps.store.patch(kind, id, { [exitColumn]: null }, etag);
  return { status: 200, body: { ok: true } };
}

/** A chosen exit time, to the minute: not before the minute the record was made, not in the future. */
function chosenExitError(chosen: Date | null, createdOn: unknown, now: Date): GuardResponse | null {
  if (!chosen) return null;
  const created = new Date(String(createdOn)).getTime();
  const createdMinute = Math.floor(created / 60_000) * 60_000;
  if (chosen.getTime() < createdMinute) return fail(400, "Masa keluar sebelum masa masuk.");
  if (chosen.getTime() > now.getTime() + 60_000) return fail(400, "Masa keluar belum berlaku.");
  return null;
}

const STATUSES: (GuardStatus | "")[] = ["", "waiting", "inside", "out"];

/** Every record of the gate, newest first, one page at a time (read-only). */
async function allRecords(
  kind: GuardKind,
  gate: GateKey,
  q: Record<string, string>,
  deps: GuardDeps,
): Promise<GuardResponse> {
  const page = Number(q.page ?? 1);
  const pageSize = Number(q.pageSize ?? 25);
  if (!Number.isInteger(page) || page < 1 || page > 5000 || !ALL_PAGE_SIZES.includes(pageSize)) return bad();
  const search = typeof q.q === "string" ? q.q.trim() : "";
  if (search.length > MAX_SEARCH) return bad();
  const status = (q.status ?? "") as GuardStatus | "";
  if (!STATUSES.includes(status)) return bad();
  let range: { fromIso?: string; toIso?: string } = {};
  if (q.from || q.to) {
    const r = mytRange(q.from, q.to, 366 * 50);
    if (!r) return fail(400, "Julat tarikh tidak sah.");
    range = r;
  }
  const xml = buildAllRecordsFetchXml(kind, { gates: gateChoices(kind, gate), page, pageSize, search, status, ...range });
  const result = await deps.dataverse.fetchXml<Record<string, unknown>>(TABLES[kind].set, xml);
  return {
    status: 200,
    body: {
      rows: result.value.map((r) => mapAllRow(kind, r)),
      total: result.total,
      more: result.moreRecords,
      page,
      pageSize,
    },
  };
}

/** Group titles allowed to read the records: OSHES admins and auditors. */
function supervisorGroups(): string[] {
  const env = process.env;
  return [
    env.VITE_OSHES_ADMIN_GROUP || env.OSHES_ADMIN_GROUP || "",
    env.VITE_OSHES_AUDITOR_GROUP || env.OSHES_AUDITOR_GROUP || "",
  ]
    .map((g) => g.trim())
    .filter(Boolean);
}

/**
 * The page query leaves signature images out (too large), so ask which of these
 * rows have one and mark them; mapRecord then shows Ada/Tiada.
 */
async function markSignatures(kind: GuardKind, rows: Record<string, unknown>[], dataverse: DataverseClient) {
  const idKey = TABLES[kind].id;
  const ids = rows.map((r) => r[idKey]).filter((v): v is string => typeof v === "string" && GUID.test(v));
  if (ids.length === 0) return;
  for (const attribute of signatureAttributes(kind)) {
    const found = await dataverse.fetchXml<Record<string, unknown>>(
      TABLES[kind].set,
      buildSignaturePresenceFetchXml(kind, attribute, ids),
    );
    const has = new Set(found.value.map((r) => r[idKey]));
    for (const r of rows) r[attribute] = has.has(r[idKey]) ? "ada" : "";
  }
}

/** Supervisor records: signed in to the portal with Microsoft (no guard cookie), admin or auditor only. */
async function records(req: GuardRequest, deps: GuardDeps): Promise<GuardResponse> {
  if (req.method !== "GET") return fail(405, "Kaedah tidak dibenarkan.");
  const token = /^Bearer\s+(\S+)$/i.exec(req.authorization ?? "")?.[1] ?? "";
  const groups = supervisorGroups();
  if (!token || groups.length === 0 || !(await deps.isMember(token, groups))) {
    return fail(403, "Akses ditolak.");
  }

  const q = req.query;
  const kind = q.kind;
  if (kind !== "contractor" && kind !== "visitor") return bad();
  if (q.gate !== "all" && !isGateKey(q.gate)) return bad();
  const range = mytRange(q.from, q.to);
  const paging = parsePaging(q);
  if (!range || !paging) return bad();

  const xml = buildRecordsFetchXml(kind, {
    gates: q.gate === "all" ? "all" : gateChoices(kind, q.gate as GateKey),
    ...range,
    ...paging,
  });
  const result = await deps.dataverse.fetchXml<Record<string, unknown>>(TABLES[kind].set, xml);
  if (!paging.includeSignatures) await markSignatures(kind, result.value, deps.dataverse);
  return {
    status: 200,
    body: {
      rows: result.value.map((r) => mapRecord(kind, r, paging.includeSignatures)),
      total: result.total,
      page: paging.page,
      pageSize: paging.pageSize,
      columns: RECORD_COLUMNS[kind],
    },
  };
}
