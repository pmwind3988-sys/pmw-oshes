/**
 * Factory addresses — the letterhead address follows the location a form is for.
 *
 * Each form can name its "location question" (on the Permit To Work: the
 * Location question, answered F1, F2, F3…), and each of that question's choices
 * can have its own address. Admins set both in Manage > Factory addresses. The
 * addresses live in their own SharePoint list, keyed by the location's name, so
 * every form that offers "F1" prints F1's address. The question picked per form
 * is kept on the form's Master Form row (`FactoryField`), which the builder
 * never writes. A form with no location question falls back to its Company
 * answer; a location with no address keeps the default letterhead address.
 */
import { COMPANY, addressLines, type CompanyProfile } from "../config/company";
import { getSelectedCompany } from "./companySelection";
import { createResponseKeyResolver } from "./responseKeys";
import type { PdfFormData } from "./FormPdfDocument";

export const FACTORY_ADDRESS_LIST = "Factory Addresses";
export const FACTORY_ADDRESS_COLUMN = "Address";
/** On the Master Form row: the name of the question whose answer picks the location. */
export const FACTORY_FIELD_COLUMN = "FactoryField";
export const MASTER_FORM_LIST = "Master Form";

/** Factory name (normalised) → address lines. */
export type FactoryAddressBook = Map<string, string[]>;

export interface FactoryAddressEntry {
  name: string;
  address: string;
}

/** Matching ignores case and runs of spaces, so "Factory  1" finds "factory 1". */
export function factoryKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/** Rows as SharePoint returns them, newest saved last wins on a duplicate name. */
export function entriesFromItems(items: Record<string, unknown>[]): FactoryAddressEntry[] {
  const byKey = new Map<string, FactoryAddressEntry>();
  for (const item of items) {
    const name = typeof item.Title === "string" ? item.Title.trim() : "";
    const address = typeof item[FACTORY_ADDRESS_COLUMN] === "string" ? (item[FACTORY_ADDRESS_COLUMN] as string).trim() : "";
    if (name) byKey.set(factoryKey(name), { name, address });
  }
  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function buildAddressBook(entries: FactoryAddressEntry[]): FactoryAddressBook {
  const book: FactoryAddressBook = new Map();
  for (const entry of entries) {
    const lines = addressLines(entry.address);
    if (entry.name.trim() && lines.length > 0) book.set(factoryKey(entry.name), lines);
  }
  return book;
}

/** The letterhead for a submission to `factory`: its own address when one is saved. */
export function profileForFactory(
  base: CompanyProfile,
  factory: string,
  book: FactoryAddressBook,
): CompanyProfile {
  const lines = factory ? book.get(factoryKey(factory)) : undefined;
  return lines ? { ...base, addressLines: lines } : base;
}

const FULL_CONTROL_ROLE_ID = 1073741829;
const READ_ROLE_ID = 1073741826;

/**
 * Only admins may change the addresses; everyone else may only read them,
 * because a PDF is built with the signed-in person's own access.
 *
 * Stops the list inheriting the site's permissions, then gives the OSHES admin
 * group and the site Owners full control, and the site Members and Visitors
 * read only. Done once: a list that already has its own permissions is left
 * as it is, so an owner's later hand-tuning in SharePoint is kept.
 */
export async function restrictFactoryAddressList(token: string, adminGroup: string): Promise<void> {
  const { spGet, spPost } = await import("./formBuilderSP");
  const site = (import.meta.env.VITE_SP_SITE_URL || "").replace(/\/$/, "");
  const list = `${site}/_api/web/lists/getbytitle('${encodeURIComponent(FACTORY_ADDRESS_LIST)}')`;

  const state = (await spGet(token, `${list}?$select=HasUniqueRoleAssignments`)) as { HasUniqueRoleAssignments?: boolean };
  if (state.HasUniqueRoleAssignments === true) return;

  if (!adminGroup) throw new Error("No OSHES admin group is configured to give edit access to.");
  const groupId = async (path: string): Promise<number | undefined> => {
    try {
      return ((await spGet(token, `${site}/_api/web/${path}?$select=Id`)) as { Id?: number }).Id;
    } catch {
      return undefined;
    }
  };
  const admins = await groupId(`sitegroups/getbyname('${encodeURIComponent(adminGroup.replace(/'/g, "''"))}')`);
  if (!admins) throw new Error(`The admin group "${adminGroup}" was not found on the site.`);
  const [owners, members, visitors] = await Promise.all([
    groupId("associatedownergroup"),
    groupId("associatedmembergroup"),
    groupId("associatedvisitorgroup"),
  ]);

  await spPost(token, `${list}/breakroleinheritance(copyRoleAssignments=false,clearSubscopes=true)`, {});
  const grant = (principal: number, role: number) =>
    spPost(token, `${list}/roleassignments/addroleassignment(principalid=${principal},roledefid=${role})`, {});
  try {
    await grant(admins, FULL_CONTROL_ROLE_ID);
    if (owners && owners !== admins) await grant(owners, FULL_CONTROL_ROLE_ID);
    if (members && members !== admins) await grant(members, READ_ROLE_ID);
    if (visitors && visitors !== admins) await grant(visitors, READ_ROLE_ID);
  } catch (error) {
    // Half done would leave a list nobody can read, so every PDF would lose its
    // address. Put the site's permissions back before reporting the failure.
    await spPost(token, `${list}/resetroleinheritance`, {}).catch(() => undefined);
    throw error;
  }
}

/** Read the address book with a SharePoint token. Missing list or no access → empty book. */
export async function loadFactoryAddressBook(token: string): Promise<FactoryAddressBook> {
  try {
    const { spGet } = await import("./formBuilderSP");
    const site = (import.meta.env.VITE_SP_SITE_URL || "").replace(/\/$/, "");
    const url = `${site}/_api/web/lists/getbytitle('${encodeURIComponent(FACTORY_ADDRESS_LIST)}')/items`
      + `?$select=Title,${FACTORY_ADDRESS_COLUMN}&$top=500`;
    const body = (await spGet(token, url)) as { value?: Record<string, unknown>[] };
    return buildAddressBook(entriesFromItems(body.value ?? []));
  } catch {
    return new Map();
  }
}

type Element = Record<string, unknown>;

function isRecord(value: unknown): value is Element {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function eachQuestion(surveyJson: unknown, visit: (element: Element) => void): void {
  const root = isRecord(surveyJson) && isRecord(surveyJson.surveyJson) ? surveyJson.surveyJson : surveyJson;
  const walk = (elements: unknown) => {
    if (!Array.isArray(elements)) return;
    for (const element of elements) {
      if (!isRecord(element)) continue;
      visit(element);
      walk(element.elements);
    }
  };
  for (const page of isRecord(root) && Array.isArray(root.pages) ? root.pages : []) {
    if (isRecord(page)) walk(page.elements);
  }
}

/** A choice as `{ value, text }`, whichever way the form wrote it. */
function choiceParts(choice: unknown): { value: string; text: string } | null {
  if (typeof choice === "string" || typeof choice === "number") {
    const text = String(choice).trim();
    return text ? { value: text, text } : null;
  }
  if (!isRecord(choice)) return null;
  const value = String(choice.value ?? choice.text ?? "").trim();
  const text = String(choice.text ?? choice.value ?? "").trim();
  return value || text ? { value: value || text, text: text || value } : null;
}

export interface ChoiceQuestion {
  name: string;
  title: string;
  /** The names the form shows for each choice, e.g. F1, F2, F3. */
  choices: string[];
}

/** Every question in a form that offers a fixed list of choices: the ones that can pick a location. */
export function choiceQuestions(surveyJson: unknown): ChoiceQuestion[] {
  const out: ChoiceQuestion[] = [];
  eachQuestion(surveyJson, (element) => {
    const name = typeof element.name === "string" ? element.name : "";
    if (!name || !Array.isArray(element.choices)) return;
    const choices = element.choices
      .map(choiceParts)
      .filter((choice): choice is { value: string; text: string } => choice !== null)
      .map((choice) => choice.text);
    if (choices.length === 0) return;
    const title = typeof element.title === "string" && element.title.trim() ? element.title.trim() : name;
    out.push({ name, title, choices });
  });
  return out;
}

/** The location a submission picked on `field`, as the form names it (F1, not its stored value). */
export function pickedLocation(
  surveyJson: unknown,
  responseData: Record<string, unknown> | null | undefined,
  field: string,
): string {
  if (!field || !responseData) return "";
  const key = createResponseKeyResolver(responseData)(field);
  const raw = key ? responseData[key] : undefined;
  const answer = Array.isArray(raw) ? raw[0] : raw;
  const value = typeof answer === "string" || typeof answer === "number" ? String(answer).trim() : "";
  if (!value) return "";
  let text = value;
  eachQuestion(surveyJson, (element) => {
    if (element.name !== field || !Array.isArray(element.choices)) return;
    for (const choice of element.choices) {
      const parts = choiceParts(choice);
      if (parts && (parts.value === value || parts.text === value)) text = parts.text;
    }
  });
  return text;
}

/** Which question picks the location on `listTitle`, from its Master Form row. Unset or unreadable → "". */
export async function loadFactoryField(token: string, listTitle: string): Promise<string> {
  if (!listTitle) return "";
  try {
    const { spGet } = await import("./formBuilderSP");
    const site = (import.meta.env.VITE_SP_SITE_URL || "").replace(/\/$/, "");
    const filter = encodeURIComponent(`Title eq '${listTitle.replace(/'/g, "''")}'`);
    const url = `${site}/_api/web/lists/getbytitle('${encodeURIComponent(MASTER_FORM_LIST)}')/items`
      + `?$filter=${filter}&$select=${FACTORY_FIELD_COLUMN}&$top=1`;
    const body = (await spGet(token, url)) as { value?: Record<string, unknown>[] };
    const field = body.value?.[0]?.[FACTORY_FIELD_COLUMN];
    return typeof field === "string" ? field.trim() : "";
  } catch {
    return "";
  }
}

/**
 * Point the PDF's letterhead at the address of the location the submission
 * picked: the form's location question, else its Company answer. Best effort:
 * if anything cannot be read the document keeps the default address.
 */
export async function applyFactoryAddress(token: string, data: PdfFormData, listTitle: string): Promise<void> {
  const field = await loadFactoryField(token, listTitle);
  const picked = field ? pickedLocation(data.surveyJson, data.responseData, field) : "";
  const location = picked || getSelectedCompany(data.responseData, data.surveyJson);
  if (!location) return;
  const book = await loadFactoryAddressBook(token);
  data.company = profileForFactory(data.company ?? COMPANY, location, book);
  // The same address, as a caption under the Location answer itself.
  const lines = picked ? book.get(factoryKey(picked)) : undefined;
  if (lines) data.locationNote = { field, lines };
}
