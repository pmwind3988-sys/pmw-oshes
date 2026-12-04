import { describe, expect, it } from "vitest";
import { gateChoices, isGateKey, TABLES } from "./gates.js";

describe("gates", () => {
  it("maps gates to location choices per table", () => {
    expect(gateChoices("contractor", "f1f2")).toEqual([471810000, 471810001]);
    expect(gateChoices("visitor", "f1f2")).toEqual([471810000, 471810001, 471810004]);
    expect(gateChoices("contractor", "f3")).toEqual([471810002]);
    expect(gateChoices("visitor", "f4")).toEqual([471810003]);
    expect(gateChoices("contractor", "corporate")).toEqual([471810004]);
    expect(gateChoices("visitor", "corporate")).toEqual([471810005]);
  });

  it("validates gate keys", () => {
    expect(isGateKey("f3")).toBe(true);
    expect(isGateKey("f5")).toBe(false);
    expect(isGateKey(undefined)).toBe(false);
  });

  it("names the tables", () => {
    expect(TABLES.contractor.set).toBe("cr336_companyemployeedetails52eds");
    expect(TABLES.visitor.exit).toBe("cr336_timeout");
  });
});
