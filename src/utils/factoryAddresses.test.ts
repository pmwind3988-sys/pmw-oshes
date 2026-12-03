import { describe, expect, it, vi } from "vitest";
import type { CompanyProfile } from "../config/company";
import { buildAddressBook, entriesFromItems, profileForFactory } from "./factoryAddresses";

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

describe("applyFactoryAddress", () => {
  it("sets the PDF letterhead from the form's Company answer", async () => {
    vi.resetModules();
    vi.doMock("./formBuilderSP", () => ({
      spGet: async () => ({ value: [{ Title: "Factory 2", Address: "Lot 2\n30000 Ipoh" }] }),
    }));
    const { applyFactoryAddress } = await import("./factoryAddresses");
    const data = {
      surveyJson: { pages: [{ elements: [{ type: "radiogroup", name: "company", title: "Company", choices: ["Factory 1", "Factory 2"] }] }] },
      responseData: { company: "Factory 2" },
      meta: { submittedBy: "", submittedAt: "", formTitle: "Permit To Work", formVersion: "1" },
    };
    await applyFactoryAddress("token", data as never);
    expect((data as { company?: CompanyProfile }).company?.addressLines).toEqual(["Lot 2", "30000 Ipoh"]);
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
    await applyFactoryAddress("token", data as never);
    expect((data as { company?: CompanyProfile }).company?.addressLines).toEqual(COMPANY.addressLines);
    vi.doUnmock("./formBuilderSP");
  });
});

describe("restrictFactoryAddressList", () => {
  async function run(unique: boolean, groups: Record<string, number | undefined>) {
    vi.resetModules();
    const posts: string[] = [];
    vi.doMock("./formBuilderSP", () => ({
      spGet: async (_token: string, url: string) => {
        if (url.includes("HasUniqueRoleAssignments")) return { HasUniqueRoleAssignments: unique };
        const key = Object.keys(groups).find((name) => url.includes(name));
        if (!key || groups[key] === undefined) throw new Error("404");
        return { Id: groups[key] };
      },
      spPost: async (_token: string, url: string) => { posts.push(url); return {}; },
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

  it("refuses, changing nothing, when the admin group cannot be found", async () => {
    const { posts, error } = await run(false, { associatedownergroup: 3 });
    expect(error?.message).toMatch(/admin group/);
    expect(posts).toEqual([]);
  });
});
