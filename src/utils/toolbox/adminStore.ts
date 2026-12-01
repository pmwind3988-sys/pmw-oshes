/**
 * Toolbox Form admin: the types list, the submissions, and who may read them.
 * Runs in the browser with the signed-in admin's SharePoint token.
 */
import { SP_FIELD_KIND, ensureListSchema, spDelete, spGet, spPatch, spPost, type SpListSchema } from "../formBuilderSP";
import { TOOLBOX_FIELDS, TOOLBOX_FORM_TITLE, TOOLBOX_LEGACY_FIELDS, TOOLBOX_TYPES_LIST } from "./config";

const SP_SITE_URL = (import.meta.env.VITE_SP_SITE_URL as string || "").replace(/\/$/, "");
const MAX_PAGES = 50;

const listUrl = (title: string) => `${SP_SITE_URL}/_api/web/lists/getbytitle('${encodeURIComponent(title.replace(/'/g, "''"))}')`;
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));

export interface AdminToolboxType {
  id: string;
  name: string;
  nameMs: string;
  active: boolean;
  sortOrder: number;
  /** ISO instant of the session, or "" when not set. */
  sessionAt: string;
  conductedBy: string;
}

export interface ToolboxRow {
  id: string;
  submittedAt: string;
  fullName: string;
  passportIc: string;
  factory: string;
  toolboxType: string;
  sessionAt: string;
  conductedBy: string;
  signatureUrl: string;
}

export const TOOLBOX_TYPES_SCHEMA: SpListSchema = {
  title: TOOLBOX_TYPES_LIST,
  description: "Toolbox Form: the toolbox types OSHES offers; the Active one is locked on the public form",
  columns: [
    { n: "NameMs", k: SP_FIELD_KIND.text },
    { n: "Active", k: SP_FIELD_KIND.text },
    { n: "SortOrder", k: SP_FIELD_KIND.number },
    { n: "SessionAt", k: SP_FIELD_KIND.dateTime },
    { n: "ConductedBy", k: SP_FIELD_KIND.text },
  ],
};

export async function ensureToolboxTypesList(token: string): Promise<void> {
  await ensureListSchema(token, TOOLBOX_TYPES_SCHEMA);
}

/** A page of SharePoint REST rows, following `odata.nextLink`. */
async function readAll(token: string, firstUrl: string): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  let url: string | undefined = firstUrl;
  for (let page = 0; url && page < MAX_PAGES; page += 1) {
    const data = (await spGet(token, url)) as { value?: Record<string, unknown>[]; "odata.nextLink"?: string; "@odata.nextLink"?: string };
    rows.push(...(data.value ?? []));
    const next = data["odata.nextLink"] ?? data["@odata.nextLink"];
    url = next ? (/^https?:\/\//i.test(next) ? next : `${SP_SITE_URL}/_api/${next.replace(/^\/+/, "")}`) : undefined;
  }
  return rows;
}

export async function loadToolboxTypes(token: string): Promise<AdminToolboxType[]> {
  const rows = await readAll(token, `${listUrl(TOOLBOX_TYPES_LIST)}/items?$select=Id,Title,NameMs,Active,SortOrder,SessionAt,ConductedBy&$top=500`);
  return rows
    .map((r) => ({
      id: str(r.Id),
      name: str(r.Title),
      nameMs: str(r.NameMs),
      active: str(r.Active).toLowerCase() === "yes",
      sortOrder: Number(r.SortOrder) || 0,
      sessionAt: str(r.SessionAt),
      conductedBy: str(r.ConductedBy),
    }))
    .sort((a, b) => a.sortOrder - b.sortOrder || Number(a.id) - Number(b.id));
}

export async function addToolboxType(token: string, name: string, nameMs: string, sortOrder: number): Promise<void> {
  await spPost(token, `${listUrl(TOOLBOX_TYPES_LIST)}/items`, { Title: name, NameMs: nameMs, Active: "no", SortOrder: sortOrder });
}

export async function updateToolboxType(
  token: string,
  id: string,
  patch: Partial<Pick<AdminToolboxType, "name" | "nameMs" | "sessionAt" | "conductedBy">>,
): Promise<void> {
  const body: Record<string, unknown> = {};
  if (patch.name !== undefined) body.Title = patch.name;
  if (patch.nameMs !== undefined) body.NameMs = patch.nameMs;
  if (patch.sessionAt !== undefined) body.SessionAt = patch.sessionAt || null;
  if (patch.conductedBy !== undefined) body.ConductedBy = patch.conductedBy;
  await spPatch(token, `${listUrl(TOOLBOX_TYPES_LIST)}/items(${Number(id)})`, body);
}

export async function deleteToolboxType(token: string, id: string): Promise<void> {
  await spDelete(token, `${listUrl(TOOLBOX_TYPES_LIST)}/items(${Number(id)})`);
}

/** Exactly one active: the chosen one on, every other one off. */
export async function setActiveToolboxType(token: string, types: AdminToolboxType[], id: string): Promise<void> {
  for (const t of types) {
    const want = t.id === id;
    if (t.active !== want) {
      await spPatch(token, `${listUrl(TOOLBOX_TYPES_LIST)}/items(${Number(t.id)})`, { Active: want ? "yes" : "no" });
    }
  }
}

/** The stored signature's address, whatever shape the column hands back. */
export function signatureUrlOf(value: unknown): string {
  if (!value) return "";
  if (typeof value === "object") {
    const v = value as Record<string, unknown>;
    if (typeof v.Url === "string") return v.Url;
    if (typeof v.serverRelativeUrl === "string") return `${str(v.serverUrl)}${v.serverRelativeUrl}`;
    return "";
  }
  const text = str(value).trim();
  if (text.startsWith("{")) {
    try {
      return signatureUrlOf(JSON.parse(text));
    } catch {
      return "";
    }
  }
  return text.split(",")[0].trim();
}

/** The Passport / IC answer; rows from before it was one answer show both old ones. */
export function passportIcOf(r: Record<string, unknown>): string {
  const combined = str(r[TOOLBOX_FIELDS.passportIc]).trim();
  if (combined) return combined;
  return [r[TOOLBOX_LEGACY_FIELDS.passportNo], r[TOOLBOX_LEGACY_FIELDS.icNumber]].map((v) => str(v).trim()).filter(Boolean).join(" / ");
}

/** Submissions between two instants (ISO), newest first. */
export async function loadToolboxRows(token: string, fromIso: string, toIso: string): Promise<ToolboxRow[]> {
  const f = TOOLBOX_FIELDS;
  const filter = `Created ge datetime'${fromIso}' and Created lt datetime'${toIso}'`;
  const url = `${listUrl(TOOLBOX_FORM_TITLE)}/items?$select=*&$filter=${encodeURIComponent(filter)}&$orderby=Created desc&$top=500`;
  const rows = await readAll(token, url);
  return rows.map((r) => ({
    id: str(r.Id),
    submittedAt: str(r.Created),
    fullName: str(r[f.fullName]),
    passportIc: passportIcOf(r),
    factory: str(r[f.factory]),
    toolboxType: str(r[f.toolboxType]),
    sessionAt: str(r[f.sessionAt]),
    conductedBy: str(r[f.conductedBy]),
    signatureUrl: signatureUrlOf(r[f.signature]),
  }));
}

export interface ResponseAccess {
  exists: boolean;
  restricted: boolean;
}

export async function readResponseAccess(token: string): Promise<ResponseAccess> {
  try {
    const data = (await spGet(token, `${listUrl(TOOLBOX_FORM_TITLE)}?$select=HasUniqueRoleAssignments`)) as { HasUniqueRoleAssignments?: boolean };
    return { exists: true, restricted: data.HasUniqueRoleAssignments === true };
  } catch {
    return { exists: false, restricted: false };
  }
}

const FULL_CONTROL_ROLE_ID = 1073741829;

/**
 * Stop the responses list inheriting the site's permissions, then give the
 * site's Owners group full control. Members and visitors lose access; the
 * server keeps writing with its own app permission, which this does not touch.
 */
export async function restrictResponsesToOwners(token: string): Promise<void> {
  const owners = (await spGet(token, `${SP_SITE_URL}/_api/web/associatedownergroup?$select=Id`)) as { Id?: number };
  if (!owners.Id) throw new Error("This site has no Owners group to give access to.");
  await spPost(token, `${listUrl(TOOLBOX_FORM_TITLE)}/breakroleinheritance(copyRoleAssignments=false,clearSubscopes=true)`, {});
  await spPost(token, `${listUrl(TOOLBOX_FORM_TITLE)}/roleassignments/addroleassignment(principalid=${owners.Id},roledefid=${FULL_CONTROL_ROLE_ID})`, {});
}

/** A signature image as bytes, for the Excel export. */
export async function fetchSignature(token: string, url: string): Promise<ArrayBuffer | null> {
  if (!url) return null;
  try {
    // Through the REST API rather than the file's own address: the API answers
    // cross-site requests carrying a token, a plain file address does not.
    const path = decodeURIComponent(new URL(url, SP_SITE_URL).pathname).replace(/'/g, "''");
    const res = await fetch(`${SP_SITE_URL}/_api/web/GetFileByServerRelativePath(decodedurl='${encodeURIComponent(path)}')/$value`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    return await res.arrayBuffer();
  } catch {
    return null;
  }
}
