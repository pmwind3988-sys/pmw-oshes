import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DataverseClient } from "./dataverse.js";
import { handleGuard, type GuardDeps, type GuardRequest } from "./handler.js";
import { buildRecordsFetchXml, mapRecord, RECORD_COLUMNS } from "./records.js";
import { createLoginBrake } from "./session.js";
import type { GuardStore } from "./store.js";

vi.mock("../logger.js", () => ({ logError: vi.fn(), logWarn: vi.fn(), logInfo: vi.fn() }));

const NOW = new Date("2026-12-04T07:50:00Z");
const BASE = {
  gates: [471810002],
  fromIso: "2026-12-03T16:00:00.000Z",
  toIso: "2026-12-04T16:00:00.000Z",
  page: 3,
  pageSize: 50,
  includeSignatures: false,
};

describe("buildRecordsFetchXml", () => {
  it("pages with a total count, filters gate and Malaysia-midnight range, newest first", () => {
    const xml = buildRecordsFetchXml("contractor", BASE);
    expect(xml).toContain('page="3" count="50" returntotalrecordcount="true"');
    expect(xml).toContain('<entity name="cr336_companyemployeedetails52ed">');
    expect(xml).toContain('<condition attribute="cr336_lokasi" operator="in"><value>471810002</value></condition>');
    expect(xml).toContain('<condition attribute="createdon" operator="ge" value="2026-12-03T16:00:00.000Z"/>');
    expect(xml).toContain('<condition attribute="createdon" operator="lt" value="2026-12-04T16:00:00.000Z"/>');
    expect(xml).toContain('<order attribute="createdon" descending="true"/>');
  });

  it("lists every choice of a multi-value gate and none for all gates", () => {
    const two = buildRecordsFetchXml("visitor", { ...BASE, gates: [471810000, 471810001, 471810004] });
    expect(two).toContain('attribute="cr336_location" operator="in"');
    expect(two).toContain("<value>471810004</value>");
    expect(buildRecordsFetchXml("visitor", { ...BASE, gates: "all" })).not.toContain("operator=\"in\"");
  });

  it("leaves signatures out unless asked", () => {
    expect(buildRecordsFetchXml("contractor", BASE)).not.toContain("signature");
    expect(buildRecordsFetchXml("contractor", BASE)).not.toContain("cr336_guardsign");
    const withSig = buildRecordsFetchXml("contractor", { ...BASE, includeSignatures: true });
    expect(withSig).toContain('<attribute name="cr336_driversignature"/>');
    expect(withSig).toContain('<attribute name="cr336_guardsign"/>');
    expect(buildRecordsFetchXml("visitor", { ...BASE, includeSignatures: true })).toContain(
      '<attribute name="cr336_signature"/>',
    );
  });
});

describe("mapRecord", () => {
  const contractorRaw = {
    createdon: "2026-12-04T01:00:00Z",
    cr336_masakemasukankenderaan: "2026-12-04T09:05:00Z",
    cr336_masakeluarkenderaan: null,
    cr336_lokasi: 471810002,
    cr336_purposeofvisit: 471810007,
    cr336_vehiclenumber52ed: "WDU 1234",
    cr336_totalemployees52ed: 3,
    cr336_safetyhelmet: true,
    cr336_safetyshoe: false,
    cr336_longpants: null,
    cr336_driversignature: "data:image/png;base64,AAA=",
    cr336_guardsign: null,
  };

  it("turns choices into labels, booleans into Ya/Tidak and keeps the header order", () => {
    const row = mapRecord("contractor", contractorRaw);
    expect(Object.keys(row)).toEqual(RECORD_COLUMNS.contractor);
    expect(row["Tujuan"]).toBe("Construction Works");
    expect(row["Lokasi"]).toBe("F3");
    expect(row["Helmet"]).toBe("Ya");
    expect(row["Shoe"]).toBe("Tidak");
    expect(row["Long Pants"]).toBe("Tidak");
    expect(row["Masuk"]).toBe("04/12/2026 9:05 AM");
    expect(row["Keluar"]).toBe("");
    expect(row["Jumlah Pekerja"]).toBe("3");
  });

  it("shows Ada/Tiada for signatures, or the data URL when included", () => {
    const row = mapRecord("contractor", contractorRaw);
    expect(row["Tandatangan Pemandu"]).toBe("Ada");
    expect(row["Tandatangan Pengawal"]).toBe("Tiada");
    const full = mapRecord("contractor", contractorRaw, true);
    expect(full["Tandatangan Pemandu"]).toBe("data:image/png;base64,AAA=");
    expect(full["Tandatangan Pengawal"]).toBe("");
  });

  it("formats the visitor date from its date part without shifting", () => {
    const row = mapRecord("visitor", {
      cr336_date: "2026-12-04T16:00:00Z",
      cr336_timein: "2026-12-04T01:15:00Z",
      cr336_location: 471810005,
      cr336_purposeofvisiting: 471810005,
      cr336_signature: "data:image/png;base64,BBB=",
    });
    expect(Object.keys(row)).toEqual(RECORD_COLUMNS.visitor);
    expect(row["Tarikh"]).toBe("04/12/2026");
    expect(row["Masuk"]).toBe("04/12/2026 9:15 AM");
    expect(row["Lokasi"]).toBe("PMW Corporate");
    expect(row["Tujuan"]).toBe("TNB FAT");
    expect(row["Tandatangan"]).toBe("Ada");
  });
});

describe("mapRecord: entry time over an hour from the saved time", () => {
  it("shows the saved time for contractors, as the guard page does", () => {
    // Real record: the form sent 23/12 5:52 PM, saved 24/12 1:48 PM.
    const raw = { createdon: "2026-12-24T05:48:33Z", cr336_masakemasukankenderaan: "2026-12-23T17:52:00Z" };
    expect(mapRecord("contractor", raw)["Masuk"]).toBe("24/12/2026 1:48 PM");
    expect(mapRecord("contractor", raw, true)["Masuk"]).toBe("24/12/2026 1:48 PM");
  });

  it("moves the visitor Tarikh with it", () => {
    // Saved 00:30 on 17/12 in Malaysia, still 16/12 in UTC.
    const row = mapRecord("visitor", { createdon: "2026-12-16T16:30:00Z", cr336_timein: "2026-12-15T04:04:00Z", cr336_date: "2026-12-15" });
    expect(row["Masuk"]).toBe("17/12/2026 12:30 AM");
    expect(row["Tarikh"]).toBe("17/12/2026");
  });

  it("keeps the form's Masuk and Tarikh when the time is within an hour", () => {
    const row = mapRecord("visitor", { createdon: "2026-12-04T01:16:00Z", cr336_timein: "2026-12-04T01:15:00Z", cr336_date: "2026-12-03" });
    expect(row["Masuk"]).toBe("04/12/2026 9:15 AM");
    expect(row["Tarikh"]).toBe("03/12/2026");
  });
});

describe("guard handler: records", () => {
  const TOKEN = "delegated-token";
  const ENV_KEYS = ["VITE_OSHES_ADMIN_GROUP", "VITE_OSHES_AUDITOR_GROUP"] as const;
  const saved: Record<string, string | undefined> = {};
  beforeEach(() => {
    for (const k of ENV_KEYS) saved[k] = process.env[k];
    process.env.VITE_OSHES_ADMIN_GROUP = "OSHES Admin";
    process.env.VITE_OSHES_AUDITOR_GROUP = "OSHES Auditor";
  });
  afterEach(() => {
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  function setup(member = true) {
    const fetchXml = vi.fn(async (_set: string, _xml: string): Promise<{ value: Record<string, unknown>[]; total: number; moreRecords: boolean }> => ({
      value: [{ cr336_lokasi: 471810002, cr336_purposeofvisit: 471810007, createdon: "2026-12-04T01:00:00Z" }],
      total: 1284,
      moreRecords: true,
    }));
    const dataverse = { fetchXml } as unknown as DataverseClient;
    const isMember = vi.fn(async (_token: string, _groups: string[]) => member);
    const deps: GuardDeps = {
      store: {} as GuardStore,
      dataverse,
      isMember,
      password: "p",
      secret: "s".repeat(32),
      brake: createLoginBrake(),
      now: () => NOW,
      sleep: async () => undefined,
    };
    const call = (query: Record<string, string>, over: Partial<GuardRequest> = {}) =>
      handleGuard(
        {
          method: "GET",
          query: {
            action: "records",
            kind: "contractor",
            gate: "f3",
            from: "2026-12-04",
            to: "2026-12-04",
            page: "3",
            pageSize: "50",
            ...query,
          },
          body: undefined,
          authorization: `Bearer ${TOKEN}`,
          ip: "1.1.1.1",
          ...over,
        },
        deps,
      );
    return { call, fetchXml, isMember };
  }

  it("answers 403 to a caller outside the admin and auditor groups, without reading Dataverse", async () => {
    const { call, fetchXml, isMember } = setup(false);
    expect((await call({})).status).toBe(403);
    expect(isMember).toHaveBeenCalledWith(TOKEN, ["OSHES Admin", "OSHES Auditor"]);
    expect(fetchXml).not.toHaveBeenCalled();
  });

  it("answers 403 without a bearer token, and needs no guard cookie", async () => {
    const { call, isMember } = setup(true);
    expect((await call({}, { authorization: undefined })).status).toBe(403);
    expect(isMember).not.toHaveBeenCalled();
    expect((await call({})).status).toBe(200);
  });

  it("returns the page, total and columns", async () => {
    const { call, fetchXml } = setup();
    const res = await call({});
    expect(res.status).toBe(200);
    const body = res.body as {
      rows: Record<string, string>[];
      total: number;
      page: number;
      pageSize: number;
      columns: string[];
    };
    expect(body.total).toBe(1284);
    expect(body.page).toBe(3);
    expect(body.pageSize).toBe(50);
    expect(body.columns).toEqual(RECORD_COLUMNS.contractor);
    expect(body.rows[0]?.["Tujuan"]).toBe("Construction Works");
    const [set, xml] = fetchXml.mock.calls[0]!;
    expect(set).toBe("cr336_companyemployeedetails52eds");
    expect(xml).toContain('page="3" count="50"');
    // The 2026-12-04 Malaysia day is 2026-12-03T16:00Z up to 2026-12-04T16:00Z.
    expect(xml).toContain('operator="ge" value="2026-12-03T16:00:00.000Z"');
    expect(xml).toContain('operator="lt" value="2026-12-04T16:00:00.000Z"');
  });

  it("rejects bad paging and ranges with 400", async () => {
    const { call, fetchXml } = setup();
    expect((await call({ pageSize: "30" })).status).toBe(400);
    expect((await call({ pageSize: "500" })).status).toBe(400);
    expect((await call({ page: "0" })).status).toBe(400);
    expect((await call({ from: "2026-09-01", to: "2026-12-04" })).status).toBe(400);
    expect((await call({ from: "2026-12-05", to: "2026-12-04" })).status).toBe(400);
    expect((await call({ from: "2026-02-30", to: "2026-03-01" })).status).toBe(400);
    expect((await call({ gate: "f9" })).status).toBe(400);
    expect((await call({ kind: "other" })).status).toBe(400);
    expect((await call({ includeSignatures: "1" })).status).toBe(400);
    expect(fetchXml).not.toHaveBeenCalled();
  });

  it("accepts exactly 92 days, all gates, and 500 only with export=1", async () => {
    const { call } = setup();
    expect((await call({ from: "2026-09-04", to: "2026-12-04", gate: "all" })).status).toBe(200);
    expect((await call({ from: "2026-09-03", to: "2026-12-04" })).status).toBe(400);
    expect((await call({ pageSize: "500", export: "1", includeSignatures: "1" })).status).toBe(200);
    // Signature exports are fetched 20 at a time to stay under the response size limit.
    expect((await call({ pageSize: "20", export: "1", includeSignatures: "1" })).status).toBe(200);
    expect((await call({ pageSize: "20" })).status).toBe(400);
  });

  it("shows Ada/Tiada from a light presence query, without loading the signature images", async () => {
    const A = "00000000-0000-4000-8000-00000000000a";
    const B = "00000000-0000-4000-8000-00000000000b";
    const { call, fetchXml } = setup();
    fetchXml.mockImplementation(async (_set: string, xml: string) => {
      if (xml.includes('operator="not-null"')) {
        // A has both signatures; B has the driver's only.
        const ids = xml.includes('attribute="cr336_guardsign" operator="not-null"') ? [A] : [A, B];
        return { value: ids.map((id) => ({ cr336_companyemployeedetails52edid: id })), total: ids.length, moreRecords: false };
      }
      return {
        value: [A, B].map((id) => ({ cr336_companyemployeedetails52edid: id, createdon: "2026-12-04T01:00:00Z" })),
        total: 2,
        moreRecords: false,
      };
    });
    const res = await call({});
    const rows = (res.body as { rows: Record<string, string>[] }).rows;
    expect(rows.map((r) => [r["Tandatangan Pemandu"], r["Tandatangan Pengawal"]])).toEqual([
      ["Ada", "Ada"],
      ["Ada", "Tiada"],
    ]);
    const main = fetchXml.mock.calls[0]![1];
    expect(main).not.toContain("cr336_driversignature");
    expect(main).not.toContain("cr336_guardsign");
    // Presence queries name only the id and filter to this page's rows.
    for (const [, xml] of fetchXml.mock.calls.slice(1)) {
      expect(xml).toContain(`<value>${A}</value><value>${B}</value>`);
      expect(xml).not.toMatch(/<attribute name="cr336_(driversignature|guardsign)"/);
    }
    expect(fetchXml).toHaveBeenCalledTimes(3);
  });

  it("skips the presence queries on an empty page and for full-signature exports", async () => {
    const { call, fetchXml } = setup();
    fetchXml.mockResolvedValueOnce({ value: [], total: 0, moreRecords: false });
    await call({});
    expect(fetchXml).toHaveBeenCalledTimes(1);
    fetchXml.mockClear();
    await call({ pageSize: "20", export: "1", includeSignatures: "1" });
    expect(fetchXml).toHaveBeenCalledTimes(1);
  });

  it("never returns Dataverse error text", async () => {
    const { call, fetchXml } = setup();
    fetchXml.mockRejectedValueOnce(new Error("Dataverse FetchXML 500: Siti binti Ali 012-3456789"));
    const res = await call({});
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain("Siti");
  });
});
