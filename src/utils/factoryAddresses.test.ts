import { describe, expect, it, vi } from "vitest";
import type { CompanyProfile } from "../config/company";
import { buildAddressBook, choiceQuestions, entriesFromItems, pickedLocation, profileForFactory } from "./factoryAddresses";

const BASE: CompanyProfile = {
  name: "",
  addressLines: ["Default line 1", "Default line 2"],
  phone: "",
  fax: "",
  sstNo: "",
  logoUrl: "/logo.png",
};

describe("factory addresses", () => {
  const book = buildAddressBook(entriesFromItems([
    { Title: "Factory 1", Address: "Lot 1, Jalan A,\nTaman B,\n31500 Lahat" },
    { Title: "Factory 2", Address: "Lot 2 | Kawasan C | 30000 Ipoh" },
    { Title: "Factory 3", Address: "   " },
  ]));

  it("prints the address saved for the submission's factory, one line per line", () => {
    expect(profileForFactory(BASE, "Factory 1", book).addressLines).toEqual(["Lot 1, Jalan A,", "Taman B,", "31500 Lahat"]);
    expect(profileForFactory(BASE, "Factory 2", book).addressLines).toEqual(["Lot 2", "Kawasan C", "30000 Ipoh"]);
  });

  it("matches the factory name regardless of case and extra spaces", () => {
    expect(profileForFactory(BASE, "  factory   1 ", book).addressLines[0]).toBe("Lot 1, Jalan A,");
  });

  it("keeps the default address when the factory has none saved, or no factory was picked", () => {
    expect(profileForFactory(BASE, "Factory 3", book)).toBe(BASE);
    expect(profileForFactory(BASE, "Factory 9", book)).toBe(BASE);
    expect(profileForFactory(BASE, "", book)).toBe(BASE);
  });

  it("keeps the rest of the letterhead unchanged", () => {
    const profile = profileForFactory({ ...BASE, phone: "05-123" }, "Factory 1", book);
    expect(profile.phone).toBe("05-123");
    expect(profile.logoUrl).toBe("/logo.png");
  });
});

const PTW = {
  pages: [{
    elements: [
      { type: "radiogroup", name: "company", title: "Company", choices: ["PMW Industries"] },
      {
        type: "panel",
        name: "details",
        elements: [{
          type: "dropdown",
          name: "Location",
          title: "Location",
          choices: [{ value: "f1", text: "F1" }, { value: "f2", text: "F2" }, "F3"],
        }],
      },
      { type: "text", name: "Remarks", title: "Remarks" },
    ],
  }],
};

describe("location questions", () => {
  it("lists only the questions with fixed choices, nested ones included, by the names the form shows", () => {
    expect(choiceQuestions(PTW)).toEqual([
      { name: "company", title: "Company", choices: ["PMW Industries"] },
      { name: "Location", title: "Location", choices: ["F1", "F2", "F3"] },
    ]);
  });

  it("reads the picked location as the form names it, whatever value it was stored as", () => {
    expect(pickedLocation(PTW, { Location: "f2" }, "Location")).toBe("F2");
    expect(pickedLocation(PTW, { Location: "F3" }, "Location")).toBe("F3");
    expect(pickedLocation(PTW, { Location: "" }, "Location")).toBe("");
    expect(pickedLocation(PTW, { Location: "f1" }, "")).toBe("");
  });
});

/** SharePoint as the PDF sees it: the form's location question, and the address book. */
function mockSharePoint(factoryField: string | null, addresses: Record<string, string>[] | Error) {
  vi.doMock("./formBuilderSP", () => ({
    spGet: async (_token: string, url: string) => {
      if (url.includes("Master%20Form")) {
        if (factoryField === null) throw new Error("column missing");
        return { value: [{ FactoryField: factoryField }] };
      }
      if (addresses instanceof Error) throw addresses;
      return { value: addresses };
    },
  }));
}

function ptwData(responseData: Record<string, unknown>) {
  return {
    surveyJson: PTW,
    responseData,
    meta: { submittedBy: "", submittedAt: "", formTitle: "Permit To Work", formVersion: "1" },
  } as { company?: CompanyProfile; surveyJson: unknown; responseData: Record<string, unknown> };
}

describe("applyFactoryAddress", () => {
  it("prints the address of the location picked on the permit", async () => {
    vi.resetModules();
    mockSharePoint("Location", [
      { Title: "F1", Address: "Lot 1\n31500 Lahat" },
      { Title: "F2", Address: "Lot 2\n30000 Ipoh" },
    ]);
    const { applyFactoryAddress } = await import("./factoryAddresses");
    const data = ptwData({ company: "PMW Industries", Location: "f2" });
    await applyFactoryAddress("token", data as never, "Permit To Work");
    expect(data.company?.addressLines).toEqual(["Lot 2", "30000 Ipoh"]);
    // And the same address as a caption under the Location answer.
    expect((data as { locationNote?: unknown }).locationNote).toEqual({ field: "Location", lines: ["Lot 2", "30000 Ipoh"] });
    vi.doUnmock("./formBuilderSP");
  });

  it("adds no caption when the address came from the Company answer", async () => {
    vi.resetModules();
    mockSharePoint(null, [{ Title: "PMW Industries", Address: "Company line" }]);
    const { applyFactoryAddress } = await import("./factoryAddresses");
    const data = ptwData({ company: "PMW Industries", Location: "f2" });
    await applyFactoryAddress("token", data as never, "Permit To Work");
    expect((data as { locationNote?: unknown }).locationNote).toBeUndefined();
    vi.doUnmock("./formBuilderSP");
  });

  it("uses the default address for a location with none saved", async () => {
    vi.resetModules();
    mockSharePoint("Location", [{ Title: "F1", Address: "Lot 1" }]);
    const { applyFactoryAddress } = await import("./factoryAddresses");
    const { COMPANY } = await import("../config/company");
    const data = ptwData({ company: "PMW Industries", Location: "F3" });
    await applyFactoryAddress("token", data as never, "Permit To Work");
    expect(data.company?.addressLines ?? COMPANY.addressLines).toEqual(COMPANY.addressLines);
    vi.doUnmock("./formBuilderSP");
  });

  it("falls back to the Company answer on a form with no location question", async () => {
    vi.resetModules();
    mockSharePoint(null, [{ Title: "PMW Industries", Address: "Company line" }]);
    const { applyFactoryAddress } = await import("./factoryAddresses");
    const data = ptwData({ company: "PMW Industries", Location: "f2" });
    await applyFactoryAddress("token", data as never, "Permit To Work");
    expect(data.company?.addressLines).toEqual(["Company line"]);
    vi.doUnmock("./formBuilderSP");
  });

  it("leaves the default letterhead when the address book cannot be read", async () => {
    vi.resetModules();
    vi.doMock("./formBuilderSP", () => ({ spGet: async () => { throw new Error("404"); } }));
    const { applyFactoryAddress } = await import("./factoryAddresses");
    const { COMPANY } = await import("../config/company");
    const data = {
      surveyJson: { pages: [] },
      responseData: { company: "Factory 2" },
      meta: { submittedBy: "", submittedAt: "", formTitle: "Permit To Work", formVersion: "1" },
    };
    await applyFactoryAddress("token", data as never, "Permit To Work");
    expect((data as { company?: CompanyProfile }).company?.addressLines).toEqual(COMPANY.addressLines);
    vi.doUnmock("./formBuilderSP");
  });
});

describe("restrictFactoryAddressList", () => {
  async function run(unique: boolean, groups: Record<string, number | undefined>, refuse?: string) {
    vi.resetModules();
    const posts: string[] = [];
    vi.doMock("./formBuilderSP", () => ({
      spGet: async (_token: string, url: string) => {
        if (url.includes("HasUniqueRoleAssignments")) return { HasUniqueRoleAssignments: unique };
        const key = Object.keys(groups).find((name) => url.includes(name));
        if (!key || groups[key] === undefined) throw new Error("404");
        return { Id: groups[key] };
      },
      spPost: async (_token: string, url: string) => {
        posts.push(url);
        if (refuse && url.includes(refuse)) throw new Error("403 Access denied");
        return {};
      },
    }));
    const { restrictFactoryAddressList } = await import("./factoryAddresses");
    try {
      await restrictFactoryAddressList("token", "OSHES Admins");
      return { posts, error: null as Error | null };
    } catch (error) {
      return { posts, error: error as Error };
    } finally {
      vi.doUnmock("./formBuilderSP");
    }
  }

  it("gives admins and owners edit access and everyone else read only", async () => {
    const { posts, error } = await run(false, {
      "getbyname": 10, associatedownergroup: 3, associatedmembergroup: 5, associatedvisitorgroup: 4,
    });
    expect(error).toBeNull();
    expect(posts[0]).toContain("breakroleinheritance(copyRoleAssignments=false");
    expect(posts.slice(1)).toEqual([
      expect.stringContaining("principalid=10,roledefid=1073741829"),
      expect.stringContaining("principalid=3,roledefid=1073741829"),
      expect.stringContaining("principalid=5,roledefid=1073741826"),
      expect.stringContaining("principalid=4,roledefid=1073741826"),
    ]);
  });

  it("leaves a list that already has its own permissions alone", async () => {
    const { posts, error } = await run(true, {});
    expect(error).toBeNull();
    expect(posts).toEqual([]);
  });

  it("puts the site's permissions back when a grant is refused halfway", async () => {
    const groups = { "getbyname": 10, associatedownergroup: 3, associatedmembergroup: 5, associatedvisitorgroup: 4 };
    const { posts, error } = await run(false, groups, "principalid=5");
    expect(error?.message).toMatch(/403/);
    expect(posts.at(-1)).toContain("resetroleinheritance");
  });

  it("reports SharePoint refusing the permission change without changing anything", async () => {
    const groups = { "getbyname": 10, associatedownergroup: 3 };
    const { posts, error } = await run(false, groups, "breakroleinheritance");
    expect(error?.message).toMatch(/403/);
    expect(posts).toEqual([expect.stringContaining("breakroleinheritance")]);
  });

  it("refuses, changing nothing, when the admin group cannot be found", async () => {
    const { posts, error } = await run(false, { associatedownergroup: 3 });
    expect(error?.message).toMatch(/admin group/);
    expect(posts).toEqual([]);
  });
});
