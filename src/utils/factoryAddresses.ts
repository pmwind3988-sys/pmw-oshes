/**
 * Factory addresses — the letterhead address follows the factory a form is for.
 *
 * Each factory (the answer to a form's Company choice, e.g. on the Permit To
 * Work) can have its own address. Admins keep the list in Manage > Factory
 * addresses; it lives in its own SharePoint list so every form and every PDF
 * reads the same book. A submission whose Company answer has no address saved
 * keeps the deployment's default letterhead address.
 */
import { COMPANY, addressLines, type CompanyProfile } from "../config/company";
import { getSelectedCompany } from "./companySelection";
import type { PdfFormData } from "./FormPdfDocument";

export const FACTORY_ADDRESS_LIST = "Factory Addresses";
export const FACTORY_ADDRESS_COLUMN = "Address";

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

/**
 * Point the PDF's letterhead at the submission's factory address. Best effort:
 * if the book cannot be read the document keeps the default address.
 */
export async function applyFactoryAddress(token: string, data: PdfFormData): Promise<void> {
  const factory = getSelectedCompany(data.responseData, data.surveyJson);
  if (!factory) return;
  const book = await loadFactoryAddressBook(token);
  data.company = profileForFactory(data.company ?? COMPANY, factory, book);
}
