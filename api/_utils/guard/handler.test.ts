import { describe, expect, it, vi } from "vitest";
import { mapAllRow } from "./all.js";
import { DataverseConflict, type DataverseClient } from "./dataverse.js";
import { handleGuard, type GuardDeps, type GuardRequest } from "./handler.js";
import { issueSession, createLoginBrake } from "./session.js";
import { createDataverseGuardStore, type Detail, type GuardStore } from "./store.js";

vi.mock("../logger.js", () => ({ logError: vi.fn(), logWarn: vi.fn(), logInfo: vi.fn() }));

const SECRET = "s".repeat(32);
const PASSWORD = "correct horse";
const NOW = new Date("2026-12-04T07:50:00Z");
const ID = "11111111-2222-3333-4444-555555555555";
const COOKIE = `guard_session=${issueSession(SECRET, PASSWORD, NOW)}`;
const PNG = "data:image/png;base64,iVBORw0KGgo=";
/** A complete contractor guard section: name, one PPE item and a signature. */
const FULL = { guardName: "Ali", helmet: true, signature: PNG };
const ETAG = 'W/"1"';

function contractor(extra: Detail = {}): Detail {
  return {
    cr336_lokasi: 471810002,
    createdon: "2026-12-04T07:00:00Z",
    cr336_namapengawalbertugas: null,
    cr336_masakeluarkenderaan: null,
    ...extra,
  };
}

function visitor(extra: Detail = {}): Detail {
  return {
    cr336_location: 471810002,
    createdon: "2026-12-04T07:00:00Z",
    cr336_nopass: null,
    cr336_timeout: null,
    ...extra,
  };
}

function setup(record: Detail | null = contractor(), now = NOW) {
  const store = {
    list: vi.fn(async () => ({ waiting: [], inside: [] })),
    get: vi.fn(async () => (record ? { record, etag: ETAG } : null)),
    patch: vi.fn(async () => undefined),
  } satisfies GuardStore;
  const sleep = vi.fn(async () => undefined);
  const deps: GuardDeps = {
    store,
    dataverse: { fetchXml: vi.fn() } as unknown as DataverseClient,
    isMember: vi.fn(async () => false),
    password: PASSWORD,
    secret: SECRET,
    brake: createLoginBrake(),
    now: () => now,
    sleep,
  };
  const call = (over: Partial<GuardRequest> & { action?: string }) => {
    const { action, body, query, ...rest } = over;
    const method = rest.method ?? "POST";
    return handleGuard(
      {
        method,
        body: method === "POST" ? { action, ...(body as object) } : undefined,
        query: method === "GET" ? { action: action ?? "", ...query } : (query ?? {}),
        cookie: COOKIE,
        ip: "1.1.1.1",
        ...rest,
      },
      deps,
    );
  };
  return { store, sleep, deps, call };
}

describe("guard handler: auth", () => {
  it("answers 401 to every action but login when there is no cookie", async () => {
    const { call, store } = setup();
    for (const [action, method] of [
      ["logout", "POST"],
      ["list", "GET"],
      ["get", "GET"],
      ["guard", "POST"],
      ["exit", "POST"],
      ["undo-exit", "POST"],
    ] as const) {
      const res = await call({ action, method, cookie: undefined, query: { kind: "contractor", gate: "f3", id: ID } });
      expect(res.status).toBe(401);
    }
    expect(store.get).not.toHaveBeenCalled();
  });

  it("logs in with the right password and sets the cookie", async () => {
    const { call, sleep } = setup();
    const res = await call({ action: "login", cookie: undefined, body: { password: PASSWORD } });
    expect(res.status).toBe(200);
    expect(res.setCookie).toContain("guard_session=");
    expect(sleep).not.toHaveBeenCalled();
  });

  it("delays a wrong password by 1 s, and blocks the 6th try with 429 without delay", async () => {
    const { call, sleep } = setup();
    for (let i = 0; i < 5; i++) {
      const res = await call({ action: "login", cookie: undefined, body: { password: "nope" } });
      expect(res.status).toBe(401);
    }
    expect(sleep).toHaveBeenCalledTimes(5);
    expect(sleep).toHaveBeenCalledWith(1000);
    const sixth = await call({ action: "login", cookie: undefined, body: { password: PASSWORD } });
    expect(sixth.status).toBe(429);
    expect(sleep).toHaveBeenCalledTimes(5);
  });

  it("logout clears the cookie", async () => {
    const { call } = setup();
    const res = await call({ action: "logout" });
    expect(res.status).toBe(200);
    expect(res.setCookie).toContain("Max-Age=0");
  });
});

describe("guard handler: list and get", () => {
  it("asks the store for the last 24 hours of the gate", async () => {
    const { call, store } = setup();
    const res = await call({ action: "list", method: "GET", query: { kind: "contractor", gate: "f3" } });
    expect(res.status).toBe(200);
    expect(store.list).toHaveBeenCalledWith("contractor", "f3", "2026-12-03T07:50:00.000Z", undefined);
    expect(res.body).toMatchObject({ today: "2026-12-04", earliest: "2026-11-28" });
  });

  it("lists whole Malaysia days inside the 7-day look-back, and refuses others", async () => {
    const { call, store } = setup();
    const list = (from: string, to: string) =>
      call({ action: "list", method: "GET", query: { kind: "contractor", gate: "f3", from, to } });
    expect((await list("2026-11-28", "2026-12-04")).status).toBe(200);
    expect(store.list).toHaveBeenLastCalledWith("contractor", "f3", "2026-11-27T16:00:00.000Z", "2026-12-04T16:00:00.000Z");
    expect((await list("2026-11-27", "2026-12-04")).status).toBe(400); // 8 days back
    expect((await list("2026-12-01", "2026-12-05")).status).toBe(400); // tomorrow
    expect((await list("2026-12-03", "")).status).toBe(400); // half a range
    expect((await list("2026-12-04", "2026-12-02")).status).toBe(400); // backwards
  });

  it("all: one page of the gate's records, newest first, with status", async () => {
    const { call, deps } = setup();
    const fetchXml = vi.fn(async () => ({
      value: [
        { cr336_companyemployeedetails52edid: "a", cr336_vehiclenumber52ed: "WDU 1", cr336_fullname52ed: "Ali", cr336_namapengawalbertugas: null },
        { cr336_companyemployeedetails52edid: "b", cr336_namapengawalbertugas: "Abu", cr336_masakeluarkenderaan: null },
        { cr336_companyemployeedetails52edid: "c", cr336_namapengawalbertugas: "Abu", cr336_masakeluarkenderaan: "2026-12-04T01:16:00Z" },
      ],
      total: 3,
      moreRecords: false,
    }));
    deps.dataverse = { fetchXml } as unknown as DataverseClient;
    const res = await call({
      action: "all",
      method: "GET",
      query: { kind: "contractor", gate: "f3", page: "2", pageSize: "10", q: "wdu%", status: "inside" },
    });
    expect(res.status).toBe(200);
    const body = res.body as { rows: { id: string; status: string; exit: string }[]; total: number; page: number };
    expect(body.rows.map((r) => r.status)).toEqual(["waiting", "inside", "out"]);
    expect(body.rows[2].exit).toBe("04/12/2026 09:16");
    expect(body.total).toBe(3);
    const xml = (fetchXml.mock.calls[0] as unknown as [string, string])[1];
    expect(xml).toContain('page="2" count="10"');
    expect(xml).toContain('<condition attribute="cr336_lokasi" operator="in"><value>471810002</value></condition>');
    expect(xml).toContain('operator="like" value="%wdu[%]%"');
    expect(xml).toContain('<condition attribute="cr336_masakeluarkenderaan" operator="null"/>');
    expect(xml).not.toMatch(/signature|contactnumber|email52ed/);
  });

  it("all: searches company name and purpose of visit for both kinds", async () => {
    const xmlFor = async (kind: string, q: string) => {
      const { call, deps } = setup();
      const fetchXml = vi.fn(async () => ({ value: [], total: 0, moreRecords: false }));
      deps.dataverse = { fetchXml } as unknown as DataverseClient;
      expect((await call({ action: "all", method: "GET", query: { kind, gate: "f3", q } })).status).toBe(200);
      return (fetchXml.mock.calls[0] as unknown as [string, string])[1];
    };
    const like = (column: string, q: string) => `<condition attribute="${column}" operator="like" value="%${q}%"/>`;
    const purpose = (column: string, ...values: number[]) =>
      `<condition attribute="${column}" operator="in">${values.map((v) => `<value>${v}</value>`).join("")}</condition>`;

    const contractorXml = await xmlFor("contractor", "CEMENT");
    expect(contractorXml).toContain(like("cr336_vehiclenumber52ed", "CEMENT"));
    expect(contractorXml).toContain(like("cr336_companyname52ed", "CEMENT"));
    expect(contractorXml).toContain(purpose("cr336_purposeofvisit", 471810001));
    // Spaces are ignored in a purpose, as in the waiting and inside lists.
    expect(await xmlFor("contractor", "lain-laintugasan")).toContain(purpose("cr336_purposeofvisit", 471810006));

    const visitorXml = await xmlFor("visitor", "ing");
    expect(visitorXml).toContain(like("cr336_name", "ing"));
    expect(visitorXml).toContain(like("cr336_companyname", "ing"));
    expect(visitorXml).toContain(purpose("cr336_purposeofvisiting", 471810000, 471810001));

    // Text that is no purpose adds no (empty, invalid) purpose condition.
    expect(await xmlFor("visitor", "Tenaga")).not.toContain('attribute="cr336_purposeofvisiting" operator');
  });

  it("all: refuses bad paging, status, search or dates", async () => {
    const { call } = setup();
    const all = (query: Record<string, string>) =>
      call({ action: "all", method: "GET", query: { kind: "contractor", gate: "f3", ...query } });
    expect((await all({ pageSize: "500" })).status).toBe(400);
    expect((await all({ page: "0" })).status).toBe(400);
    expect((await all({ status: "gone" })).status).toBe(400);
    expect((await all({ q: "x".repeat(51) })).status).toBe(400);
    expect((await all({ from: "2026-12-04" })).status).toBe(400);
  });

  it("returns the record with its purpose label and no odata annotations", async () => {
    const { call } = setup(contractor({ cr336_purposeofvisit: 471810001, "@odata.etag": "x" }));
    const res = await call({ action: "get", method: "GET", query: { kind: "contractor", gate: "f3", id: ID } });
    expect(res.status).toBe(200);
    const record = (res.body as { record: Detail }).record;
    expect(record.purposeLabel).toBe("Cement");
    expect(record).not.toHaveProperty("@odata.etag");
  });

  it("answers 404 for a record outside the gate or missing", async () => {
    const q = { kind: "contractor", gate: "f3", id: ID };
    const wrongGate = setup(contractor({ cr336_lokasi: 471810003 }));
    expect((await wrongGate.call({ action: "get", method: "GET", query: q })).status).toBe(404);
    const missing = setup(null);
    expect((await missing.call({ action: "get", method: "GET", query: q })).status).toBe(404);
  });

  it("reads an old record as not editable, and refuses to change it", async () => {
    const q = { kind: "contractor", gate: "f3", id: ID };
    const old = setup(contractor({ createdon: "2026-11-27T15:59:59Z" }));
    const res = await old.call({ action: "get", method: "GET", query: q });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: "waiting", editable: false });
    expect((await old.call({ action: "exit", body: q })).status).toBe(404);
    expect(old.store.patch).not.toHaveBeenCalled();
    const week = setup(contractor({ createdon: "2026-11-27T16:00:00Z" }));
    expect((await week.call({ action: "get", method: "GET", query: q })).body).toMatchObject({ editable: true });
  });

  it("answers 400 for a bad id, gate or kind", async () => {
    const { call, store } = setup();
    const get = (query: Record<string, string>) => call({ action: "get", method: "GET", query });
    expect((await get({ kind: "contractor", gate: "f3", id: "not-a-guid" })).status).toBe(400);
    expect((await get({ kind: "contractor", gate: "f9", id: ID })).status).toBe(400);
    expect((await get({ kind: "alien", gate: "f3", id: ID })).status).toBe(400);
    expect((await call({ action: "list", method: "GET", query: { kind: "alien", gate: "f3" } })).status).toBe(400);
    expect(store.get).not.toHaveBeenCalled();
  });
});

describe("guard handler: guard section", () => {
  const base = { kind: "contractor", id: ID, gate: "f3" };

  it("writes exactly the six allow-listed columns and drops unknown fields", async () => {
    const { call, store } = setup();
    const res = await call({
      action: "guard",
      body: { ...base, guardName: "  Ali ", helmet: true, shoe: false, longPants: true, pass: "P1", signature: PNG, cr336_fullname52ed: "x", evil: 1 },
    });
    expect(res.status).toBe(200);
    expect(store.patch).toHaveBeenCalledWith(
      "contractor",
      ID,
      {
        cr336_namapengawalbertugas: "Ali",
        cr336_safetyhelmet: true,
        cr336_safetyshoe: false,
        cr336_longpants: true,
        cr336_nopass: "P1",
        cr336_guardsign: PNG,
      },
      ETAG,
    );
  });

  it("rejects blank name, no PPE ticked, no signature, long pass, bad or oversized signature", async () => {
    const cases: Record<string, unknown>[] = [
      { ...FULL, guardName: "  " },
      { ...FULL, helmet: false },
      { ...FULL, signature: "" },
      { guardName: "Ali", helmet: true },
      { ...FULL, pass: "x".repeat(101) },
      { ...FULL, signature: "data:image/jpeg;base64,AAAA" },
      { ...FULL, signature: "hello" },
      { ...FULL, signature: `data:image/png;base64,${"A".repeat(200_000)}` },
    ];
    for (const extra of cases) {
      const { call, store } = setup();
      expect((await call({ action: "guard", body: { ...base, ...extra } })).status).toBe(400);
      expect(store.patch).not.toHaveBeenCalled();
    }
  });

  it("refuses with 409 when the guard name is already filled", async () => {
    const { call, store } = setup(contractor({ cr336_namapengawalbertugas: "Siti" }));
    const res = await call({ action: "guard", body: { ...base, ...FULL } });
    expect(res.status).toBe(409);
    expect(store.patch).not.toHaveBeenCalled();
  });

  it("Hantar & rekod masa keluar: writes the guard section and the exit time together", async () => {
    const { call, store } = setup();
    const res = await call({ action: "guard", body: { ...base, ...FULL, exitNow: true } });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, at: "2026-12-04T07:50:00Z", chosen: false });
    expect(store.patch).toHaveBeenCalledWith(
      "contractor",
      ID,
      expect.objectContaining({ cr336_namapengawalbertugas: "Ali", cr336_masakeluarkenderaan: "2026-12-04T07:50:00Z" }),
      ETAG,
    );
    const v = setup(visitor());
    await v.call({ action: "guard", body: { kind: "visitor", id: ID, gate: "f3", pass: "7", exitNow: true } });
    expect(v.store.patch).toHaveBeenCalledWith("visitor", ID, { cr336_nopass: "7", cr336_timeout: "2026-12-04T07:50:00Z" }, ETAG);
    const gone = setup(contractor({ cr336_masakeluarkenderaan: "2026-12-04T07:00:00Z" }));
    expect((await gone.call({ action: "guard", body: { ...base, ...FULL, exitNow: true } })).status).toBe(409);
    expect(gone.store.patch).not.toHaveBeenCalled();
  });

  it("Hantar & pilih masa keluar: writes the chosen Malaysia time as UTC", async () => {
    // NOW is 15:50 MYT on 4 Dec; the record was created 15:00 MYT.
    const { call, store } = setup();
    const res = await call({ action: "guard", body: { ...base, ...FULL, exitAt: "2026-12-04T15:20" } });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, at: "2026-12-04T07:20:00Z", chosen: true });
    expect(store.patch).toHaveBeenCalledWith(
      "contractor",
      ID,
      expect.objectContaining({ cr336_namapengawalbertugas: "Ali", cr336_masakeluarkenderaan: "2026-12-04T07:20:00Z" }),
      ETAG,
    );
  });

  it("refuses a chosen exit time that is malformed, before entry or in the future", async () => {
    for (const exitAt of ["2026-12-04 15:20", "2026-02-31T10:00", "2026-12-04T14:59", "2026-12-04T15:52", 123]) {
      const { call, store } = setup();
      const res = await call({ action: "guard", body: { ...base, ...FULL, exitAt } });
      expect(res.status, String(exitAt)).toBe(400);
      expect(store.patch).not.toHaveBeenCalled();
    }
    const edge = setup();
    expect((await edge.call({ action: "guard", body: { ...base, ...FULL, exitAt: "2026-12-04T15:00" } })).status).toBe(200);
  });

  it("visitor: blank pass is 400; otherwise writes only cr336_nopass", async () => {
    const vbase = { kind: "visitor", id: ID, gate: "f3" };
    const blank = setup(visitor());
    expect((await blank.call({ action: "guard", body: { ...vbase, pass: "  " } })).status).toBe(400);
    const ok = setup(visitor());
    const res = await ok.call({ action: "guard", body: { ...vbase, pass: " V7 ", ...FULL, helmet: true } });
    expect(res.status).toBe(200);
    expect(ok.store.patch).toHaveBeenCalledWith("visitor", ID, { cr336_nopass: "V7" }, ETAG);
  });

  it("turns a store conflict into 409 with the plain message", async () => {
    const { call, store } = setup();
    store.patch.mockRejectedValueOnce(new DataverseConflict());
    const res = await call({ action: "guard", body: { ...base, ...FULL } });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "Sudah dikemas kini oleh peranti lain." });
  });

  it("does not leak a store error's message", async () => {
    const { call, store } = setup();
    store.patch.mockRejectedValueOnce(new Error("Dataverse PATCH 500: Ahmad bin Ali 0123456789"));
    const res = await call({ action: "guard", body: { ...base, ...FULL } });
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain("Ahmad");
  });
});

describe("guard handler: exit and undo", () => {
  const body = { kind: "contractor", id: ID, gate: "f3" };

  it("writes a contractor exit as true UTC (as Dataverse's own form does) and returns it", async () => {
    const { call, store } = setup();
    const res = await call({ action: "exit", body });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ at: "2026-12-04T07:50:00Z" });
    expect(store.patch).toHaveBeenCalledWith(
      "contractor",
      ID,
      { cr336_masakeluarkenderaan: "2026-12-04T07:50:00Z" },
      ETAG,
    );
  });

  it("Keluar with a chosen time: writes that Malaysia time as UTC, refuses bad times", async () => {
    const { call, store } = setup();
    const res = await call({ action: "exit", body: { ...body, exitAt: "2026-12-04T15:20" } });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ at: "2026-12-04T07:20:00Z", chosen: true });
    expect(store.patch).toHaveBeenCalledWith("contractor", ID, { cr336_masakeluarkenderaan: "2026-12-04T07:20:00Z" }, ETAG);
    for (const exitAt of ["2026-12-04 15:20", "2026-12-04T14:59", "2026-12-04T15:52", 123]) {
      const bad = setup();
      expect((await bad.call({ action: "exit", body: { ...body, exitAt } })).status, String(exitAt)).toBe(400);
      expect(bad.store.patch).not.toHaveBeenCalled();
    }
  });

  it("writes a visitor exit as true UTC", async () => {
    const { call, store } = setup(visitor());
    const res = await call({ action: "exit", body: { ...body, kind: "visitor" } });
    expect(res.body).toEqual({ at: "2026-12-04T07:50:00Z" });
    expect(store.patch).toHaveBeenCalledWith("visitor", ID, { cr336_timeout: "2026-12-04T07:50:00Z" }, ETAG);
  });

  it("refuses a second exit with 409", async () => {
    const { call, store } = setup(contractor({ cr336_masakeluarkenderaan: "2026-12-04T07:40:00Z" }));
    expect((await call({ action: "exit", body })).status).toBe(409);
    expect(store.patch).not.toHaveBeenCalled();
  });

  it("undo within 120 s with the matching value writes null", async () => {
    // Dataverse returns the value without milliseconds; it must still match.
    const { call, store } = setup(contractor({ cr336_masakeluarkenderaan: "2026-12-04T07:48:00Z" }));
    const res = await call({ action: "undo-exit", body: { ...body, at: "2026-12-04T07:48:00.000Z" } });
    expect(res.status).toBe(200);
    expect(store.patch).toHaveBeenCalledWith("contractor", ID, { cr336_masakeluarkenderaan: null }, ETAG);
  });

  it("undo refuses a different stored value or one older than 120 s", async () => {
    const other = setup(contractor({ cr336_masakeluarkenderaan: "2026-12-04T07:49:00Z" }));
    expect((await other.call({ action: "undo-exit", body: { ...body, at: "2026-12-04T07:48:00.000Z" } })).status).toBe(409);
    const late = setup(contractor({ cr336_masakeluarkenderaan: "2026-12-04T07:47:59Z" }));
    expect((await late.call({ action: "undo-exit", body: { ...body, at: "2026-12-04T07:47:59.000Z" } })).status).toBe(409);
    const cleared = setup(contractor());
    expect((await cleared.call({ action: "undo-exit", body: { ...body, at: "2026-12-04T07:48:00.000Z" } })).status).toBe(409);
    for (const s of [other, late, cleared]) expect(s.store.patch).not.toHaveBeenCalled();
  });

  it("exit then undo round-trips through a store that keeps whole seconds", async () => {
    const at = new Date("2026-12-04T07:50:00.789Z");
    const { call, store } = setup(contractor(), at);
    const exit = await call({ action: "exit", body });
    const written = (store.patch.mock.calls[0] as unknown[])[2] as Record<string, string>;
    // Dataverse drops fractions; the page may send back either form of `at`.
    const stored = new Date(written.cr336_masakeluarkenderaan).toISOString().replace(/\.\d+Z$/, "Z");
    const next = setup(contractor({ cr336_masakeluarkenderaan: stored }), new Date(at.getTime() + 30_000));
    for (const sent of [(exit.body as { at: string }).at, new Date(stored).toISOString()]) {
      next.store.patch.mockClear();
      const res = await next.call({ action: "undo-exit", body: { ...body, at: sent } });
      expect(res.status).toBe(200);
      expect(next.store.patch).toHaveBeenCalledWith("contractor", ID, { cr336_masakeluarkenderaan: null }, ETAG);
    }
  });

  it("undo needs a valid `at`", async () => {
    const { call } = setup(contractor({ cr336_masakeluarkenderaan: "2026-12-04T07:48:00Z" }));
    expect((await call({ action: "undo-exit", body })).status).toBe(400);
  });
});

describe("entry time over an hour from the saved time", () => {
  const stale = {
    createdon: "2026-12-04T07:00:00Z", // 15:00 MYT
    cr336_masakemasukankenderaan: "2026-12-03T17:52:00Z",
  };

  it("shows the saved time in the all-records row", () => {
    expect(mapAllRow("contractor", stale).entry).toBe("04/12/2026 15:00");
    expect(mapAllRow("visitor", { createdon: stale.createdon, cr336_timein: "2026-11-20T12:39:00Z" }).entry).toBe("04/12/2026 15:00");
  });

  it("gives the record page the same time and leaves the stored one alone", async () => {
    const { call } = setup(contractor(stale));
    const res = await call({ action: "get", method: "GET", query: { kind: "contractor", gate: "f3", id: ID } });
    expect(res.body).toMatchObject({
      record: { entryAt: "2026-12-04T07:00:00.000Z", cr336_masakemasukankenderaan: stale.cr336_masakemasukankenderaan },
    });
  });

  it("shows the saved time in the waiting list", async () => {
    const get = vi.fn(async () => ({ body: { value: [stale] } as unknown, etag: ETAG }));
    const client = { get, patch: vi.fn(), fetchXml: vi.fn() } as unknown as DataverseClient;
    const out = await createDataverseGuardStore(client).list("contractor", "f3", "2026-12-03T07:50:00.000Z");
    expect(out.waiting[0].time).toBe("04/12/2026 15:00");
  });
});

describe("dataverse guard store", () => {
  function fakeClient(rows: Detail[]) {
    const get = vi.fn(async () => ({ body: { value: rows } as unknown, etag: ETAG }));
    const client = { get, patch: vi.fn(), fetchXml: vi.fn() } as unknown as DataverseClient;
    return { client, get };
  }

  it("builds the gate filter and splits waiting from inside", async () => {
    const { client, get } = fakeClient([
      { cr336_companyemployeedetails52edid: "a", cr336_vehiclenumber52ed: "WDU 1", cr336_companyname52ed: "ABC", cr336_purposeofvisit: 471810001, cr336_masakemasukankenderaan: "2026-12-04T15:37:00Z", cr336_namapengawalbertugas: null, cr336_masakeluarkenderaan: null },
      { cr336_companyemployeedetails52edid: "b", cr336_vehiclenumber52ed: "JKL 2", cr336_companyname52ed: "XYZ", cr336_namapengawalbertugas: "Ali", cr336_masakeluarkenderaan: null },
      { cr336_companyemployeedetails52edid: "c", cr336_namapengawalbertugas: "Ali", cr336_masakeluarkenderaan: "2026-12-04T10:00:00Z" },
    ]);
    const out = await createDataverseGuardStore(client).list(
      "contractor",
      "f1f2",
      "2026-12-03T07:50:00.000Z",
      "2026-12-04T16:00:00.000Z",
    );
    expect(out.waiting).toEqual([{ id: "a", title: "WDU 1", name: "", subtitle: "ABC · Cement", time: "04/12/2026 15:37" }]);
    expect(out.inside.map((r) => r.id)).toEqual(["b"]);
    const path = (get.mock.calls[0] as unknown as [string])[0];
    expect(decodeURIComponent(path)).toContain(
      "$filter=(cr336_lokasi eq 471810000 or cr336_lokasi eq 471810001) and createdon ge 2026-12-03T07:50:00.000Z" +
        " and createdon lt 2026-12-04T16:00:00.000Z" +
        " and (cr336_namapengawalbertugas eq null or cr336_masakeluarkenderaan eq null)",
    );
    expect(path).toContain("cr336_fullname52ed");
    expect(path).toContain("$orderby=createdon desc&$top=500");
    expect(path).not.toMatch(/signature|contactnumber|email52ed/);
  });

  it("loads the guard's own answers with a contractor record, for the read-only guard section", async () => {
    const { client, get } = fakeClient([]);
    await createDataverseGuardStore(client).get("contractor", ID);
    const path = (get.mock.calls[0] as unknown as [string])[0];
    for (const col of ["cr336_namapengawalbertugas", "cr336_safetyhelmet", "cr336_safetyshoe", "cr336_longpants", "cr336_guardsign", "cr336_nopass", "cr336_masakeluarkenderaan"]) {
      expect(path).toContain(col);
    }
  });

  it("returns null for a record Dataverse does not have", async () => {
    const client = {
      get: vi.fn(async () => {
        throw new Error("Dataverse GET 404: {}");
      }),
    } as unknown as DataverseClient;
    expect(await createDataverseGuardStore(client).get("visitor", ID)).toBeNull();
  });
});
