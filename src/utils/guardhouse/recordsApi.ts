/**
 * recordsApi.ts — the supervisor's guardhouse records from `/api/guard`.
 *
 * The server reads Dataverse with its own credential; the browser proves who is
 * asking with the person's delegated SharePoint token, and the server checks
 * that they are an OSHES admin or auditor.
 */
import { msalInstance } from "../../auth/msalConfig";
import { acquireAccessTokenSilentOrRedirect } from "../authRecovery";
import { testRunSharePointScope } from "../testRunLaunch";
import type { GateKey, GuardKind } from "../../../api/_utils/guard/gates";

export type { GuardKind };
export type GateFilter = GateKey | "all";
export type PageSize = 25 | 50 | 100;

export interface RecordsFilters {
  kind: GuardKind;
  gate: GateFilter;
  /** Malaysia dates, yyyy-mm-dd, both inclusive. */
  from: string;
  to: string;
}

export interface RecordsParams extends RecordsFilters {
  page: number;
  pageSize: PageSize;
}

export interface RecordsPage {
  /** Each row keyed by column header. */
  rows: Record<string, string>[];
  total: number;
  page: number;
  pageSize: number;
  columns: string[];
}

/** Dataverse stops counting at 5,000, and exports stop there too. */
export const COUNT_CAP = 5000;
const EXPORT_PAGE_SIZE = 500;
/** Signature pictures are large; 20 rows keep each response under Vercel's 4.5 MB limit. */
const SIGNATURE_EXPORT_PAGE_SIZE = 20;

async function delegatedToken(): Promise<string> {
  const account = msalInstance.getActiveAccount() ?? msalInstance.getAllAccounts()[0];
  if (!account) throw new Error("Sila log masuk semula.");
  return acquireAccessTokenSilentOrRedirect(msalInstance, { scopes: [testRunSharePointScope()], account });
}

async function getPage(query: Record<string, string>, signal?: AbortSignal): Promise<RecordsPage> {
  const token = await delegatedToken();
  const res = await fetch(`/api/guard?${new URLSearchParams({ action: "records", ...query })}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal,
  });
  const data = (await res.json().catch(() => ({}))) as Partial<RecordsPage> & { error?: string };
  if (!res.ok || !Array.isArray(data.rows) || !Array.isArray(data.columns)) {
    throw new Error(data.error || `Rekod tidak dapat dimuatkan (${res.status}).`);
  }
  return data as RecordsPage;
}

const filterQuery = ({ kind, gate, from, to }: RecordsFilters) => ({ kind, gate, from, to });

/** One page of records for the on-screen table (signatures as Ada/Tiada). */
export function fetchRecords(params: RecordsParams, signal: AbortSignal): Promise<RecordsPage> {
  return getPage({ ...filterQuery(params), page: String(params.page), pageSize: String(params.pageSize) }, signal);
}

/**
 * Every matching record, up to 5,000: 500 at a time, or 20 at a time with
 * `includeSignatures`, where the signature cells are PNG data URLs (for Excel
 * pictures). Pass `signal` to stop early.
 */
export async function fetchAllForExport(
  params: RecordsFilters & { includeSignatures: boolean },
  onProgress: (loaded: number, total: number) => void,
  signal?: AbortSignal,
): Promise<{ columns: string[]; rows: string[][]; capped: boolean }> {
  const pageSize = params.includeSignatures ? SIGNATURE_EXPORT_PAGE_SIZE : EXPORT_PAGE_SIZE;
  const chunk = (page: number) =>
    getPage(
      {
        ...filterQuery(params),
        page: String(page),
        pageSize: String(pageSize),
        export: "1",
        ...(params.includeSignatures ? { includeSignatures: "1" } : {}),
      },
      signal,
    );

  const first = await chunk(1);
  const { columns } = first;
  const goal = Math.min(first.total, COUNT_CAP);
  const rows: string[][] = [];
  const add = (data: RecordsPage) => {
    for (const row of data.rows) rows.push(columns.map((c) => row[c] ?? ""));
    onProgress(Math.min(rows.length, goal), goal);
  };

  add(first);
  // A short page means Dataverse has nothing more, whatever the count said.
  for (let page = 2, last = first; rows.length < goal && last.rows.length === pageSize; page++) {
    last = await chunk(page);
    add(last);
  }
  return { columns, rows: rows.slice(0, COUNT_CAP), capped: first.total >= COUNT_CAP };
}
