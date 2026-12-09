import { describe, expect, it, vi } from "vitest";
import { createDataverseClient, DataverseConflict, failureInfo } from "./dataverse.js";

function client(res: Response) {
  const fetchImpl = vi.fn(async () => res);
  const c = createDataverseClient({
    baseUrl: "https://org.example.dynamics.com/",
    getToken: async () => "tok",
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
  return { c, fetchImpl };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("dataverse client", () => {
  it("get sends auth headers and returns the etag", async () => {
    const { c, fetchImpl } = client(json({ "@odata.etag": 'W/"123"', name: "x" }));
    const r = await c.get<{ name: string }>("/cr336_visitordatas(abc)");
    expect(r.etag).toBe('W/"123"');
    expect(r.body.name).toBe("x");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://org.example.dynamics.com/api/data/v9.2/cr336_visitordatas(abc)");
    const h = init.headers as Record<string, string>;
    expect(h.Authorization).toBe("Bearer tok");
    expect(h.Accept).toBe("application/json");
    expect(h["OData-Version"]).toBe("4.0");
  });

  it("get rejects on a non-ok response", async () => {
    const { c } = client(json({ error: "nope" }, 404));
    await expect(c.get("/x")).rejects.toThrow(/404/);
  });

  it("patch sends If-Match", async () => {
    const { c, fetchImpl } = client(new Response(null, { status: 204 }));
    await c.patch("/cr336_visitordatas(abc)", { cr336_nopass: "7" }, 'W/"1"');
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.method).toBe("PATCH");
    expect((init.headers as Record<string, string>)["If-Match"]).toBe('W/"1"');
    expect(init.body).toBe(JSON.stringify({ cr336_nopass: "7" }));
  });

  it("patch throws DataverseConflict on 412", async () => {
    const { c } = client(new Response("stale", { status: 412 }));
    const err = await c.patch("/x", {}, "e").catch((e) => e);
    expect(err).toBeInstanceOf(DataverseConflict);
    expect(err).toBeInstanceOf(Error);
  });

  it("patch throws a plain error on other failures", async () => {
    const { c } = client(new Response("bad", { status: 400 }));
    const err = await c.patch("/x", {}, "e").catch((e) => e);
    expect(err).not.toBeInstanceOf(DataverseConflict);
    expect(String(err.message)).toMatch(/400/);
  });

  it("fetchXml encodes the xml and reads the total", async () => {
    const { c, fetchImpl } = client(
      json({
        value: [{ a: 1 }],
        "@Microsoft.Dynamics.CRM.totalrecordcount": 42,
        "@Microsoft.Dynamics.CRM.morerecords": true,
      }),
    );
    const xml = '<fetch count="1"><entity name="x"/></fetch>';
    const r = await c.fetchXml<{ a: number }>("cr336_visitordatas", xml);
    expect(r).toEqual({ value: [{ a: 1 }], total: 42, moreRecords: true });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      `https://org.example.dynamics.com/api/data/v9.2/cr336_visitordatas?fetchXml=${encodeURIComponent(xml)}`,
    );
    expect((init.headers as Record<string, string>).Prefer).toBe('odata.include-annotations="*"');
  });

  it("fetchXml defaults total and moreRecords when annotations are absent", async () => {
    const { c } = client(json({ value: [{}, {}] }));
    expect(await c.fetchXml("s", "<fetch/>")).toEqual({ value: [{}, {}], total: 2, moreRecords: false });
  });
});

describe("failureInfo (safe to log: no record data)", () => {
  it("reads the step, status and AAD code from a token failure", () => {
    const err = new Error(
      'Dataverse token acquisition failed: 401 {"error":"invalid_client","error_description":"AADSTS7000222: The provided client secret keys for app are expired."}',
    );
    expect(failureInfo(err)).toEqual({ step: "token", upstream: 401, code: "AADSTS7000222" });
  });

  it("reads the step, status and Dataverse code from a request failure", () => {
    const err = new Error(
      'Dataverse FetchXML 403: {"error":{"code":"0x80072560","message":"The user is not a member of the organization. Ali bin Abu"}}',
    );
    expect(failureInfo(err)).toEqual({ step: "FetchXML", upstream: 403, code: "0x80072560" });
  });

  it("never returns free text from the body", () => {
    const err = new Error('Dataverse GET 400: {"error":{"code":"Ali bin Abu 012-3456789","message":"x"}}');
    expect(failureInfo(err)).toEqual({ step: "GET", upstream: 400 });
  });

  it("names other errors by type only", () => {
    expect(failureInfo(new TypeError("fetch failed: secret stuff"))).toEqual({ step: "TypeError" });
    expect(failureInfo("weird")).toEqual({ step: "unknown" });
  });
});
