import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../auth/msalConfig", () => ({
  msalInstance: { getActiveAccount: () => ({ username: "admin@pmw.gov.my" }), getAllAccounts: () => [] },
}));
vi.mock("../authRecovery", () => ({ acquireAccessTokenSilentOrRedirect: vi.fn(async () => "tok-1") }));
vi.mock("../testRunLaunch", () => ({ testRunSharePointScope: () => "https://x.sharepoint.com/AllSites.Manage" }));

import { fetchAllForExport, fetchRecords } from "./recordsApi";

const filters = { kind: "contractor", gate: "f3", from: "2026-12-01", to: "2026-12-04" } as const;

function respond(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("fetchRecords", () => {
  it("asks for one page with the delegated token and passes the abort signal on", async () => {
    fetchMock.mockResolvedValue(respond({ rows: [], total: 0, page: 2, pageSize: 25, columns: ["Masuk"] }));
    const signal = new AbortController().signal;
    const page = await fetchRecords({ ...filters, page: 2, pageSize: 25 }, signal);
    expect(page.columns).toEqual(["Masuk"]);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/guard?action=records&kind=contractor&gate=f3&from=2026-12-01&to=2026-12-04&page=2&pageSize=25");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok-1");
    expect(init.signal).toBe(signal);
  });

  it("throws the server's message on an error", async () => {
    fetchMock.mockResolvedValue(respond({ error: "Akses ditolak." }, 403));
    await expect(fetchRecords({ ...filters, page: 1, pageSize: 50 }, new AbortController().signal)).rejects.toThrow("Akses ditolak.");
  });
});

describe("fetchAllForExport", () => {
  const rowsOf = (n: number, sig = "Ada") => Array.from({ length: n }, (_, i) => ({ Masuk: `r${i}`, Tandatangan: sig }));

  it("pages 20 at a time with signatures for Excel, until a short page", async () => {
    const cols = ["Masuk", "Tandatangan"];
    fetchMock
      .mockResolvedValueOnce(respond({ rows: rowsOf(20), total: 45, page: 1, pageSize: 20, columns: cols }))
      .mockResolvedValueOnce(respond({ rows: rowsOf(20), total: 45, page: 2, pageSize: 20, columns: cols }))
      .mockResolvedValueOnce(respond({ rows: rowsOf(5), total: 45, page: 3, pageSize: 20, columns: cols }));
    const progress: [number, number][] = [];
    const out = await fetchAllForExport({ ...filters, includeSignatures: true }, (l, t) => progress.push([l, t]));
    expect(out.rows).toHaveLength(45);
    expect(out.rows[0]).toEqual(["r0", "Ada"]);
    expect(out.columns).toEqual(cols);
    expect(out.capped).toBe(false);
    expect(progress).toEqual([[20, 45], [40, 45], [45, 45]]);
    const urls = fetchMock.mock.calls.map((c) => c[0] as string);
    expect(urls).toHaveLength(3);
    expect(urls[0]).toContain("page=1&pageSize=20&export=1&includeSignatures=1");
    expect(urls[1]).toContain("page=2&pageSize=20");
    expect(urls[2]).toContain("page=3&pageSize=20");
  });

  it("stops at a short page even when the count promised more (500 for CSV)", async () => {
    const cols = ["Masuk", "Tandatangan"];
    fetchMock
      .mockResolvedValueOnce(respond({ rows: rowsOf(500), total: 900, page: 1, pageSize: 500, columns: cols }))
      .mockResolvedValueOnce(respond({ rows: rowsOf(100), total: 900, page: 2, pageSize: 500, columns: cols }));
    const out = await fetchAllForExport({ ...filters, includeSignatures: false }, () => {});
    expect(out.rows).toHaveLength(600);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toContain("pageSize=500");
  });

  it("passes the abort signal to every request", async () => {
    const cols = ["Masuk", "Tandatangan"];
    fetchMock
      .mockResolvedValueOnce(respond({ rows: rowsOf(20), total: 25, page: 1, pageSize: 20, columns: cols }))
      .mockResolvedValueOnce(respond({ rows: rowsOf(5), total: 25, page: 2, pageSize: 20, columns: cols }));
    const signal = new AbortController().signal;
    await fetchAllForExport({ ...filters, includeSignatures: true }, () => {}, signal);
    for (const c of fetchMock.mock.calls) expect((c[1] as RequestInit).signal).toBe(signal);
  });

  it("leaves signatures out for CSV", async () => {
    fetchMock.mockResolvedValueOnce(respond({ rows: rowsOf(3), total: 3, page: 1, pageSize: 500, columns: ["Masuk", "Tandatangan"] }));
    await fetchAllForExport({ ...filters, includeSignatures: false }, () => {});
    expect(fetchMock.mock.calls[0][0]).not.toContain("includeSignatures");
    expect(fetchMock.mock.calls[0][0]).toContain("export=1");
  });

  it("stops at 5,000 rows and says it was capped", async () => {
    for (let p = 1; p <= 10; p++) {
      fetchMock.mockResolvedValueOnce(respond({ rows: rowsOf(500), total: 5000, page: p, pageSize: 500, columns: ["Masuk", "Tandatangan"] }));
    }
    const out = await fetchAllForExport({ ...filters, includeSignatures: false }, () => {});
    expect(fetchMock).toHaveBeenCalledTimes(10);
    expect(out.rows).toHaveLength(5000);
    expect(out.capped).toBe(true);
  });
});
