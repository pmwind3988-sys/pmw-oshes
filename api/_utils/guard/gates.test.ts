import { describe, expect, it } from "vitest";
import { formatPlate, gateChoices, isGateKey, TABLES } from "./gates.js";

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

describe("formatPlate", () => {
  it("spaces and upper-cases Malaysian plates, leaves others tidy", () => {
    expect(formatPlate("wxy1234")).toBe("WXY 1234");
    expect(formatPlate(" ab 123 ")).toBe("AB 123");
    expect(formatPlate("B-123a")).toBe("B 123 A");
    expect(formatPlate("VCD 88")).toBe("VCD 88");
    expect(formatPlate("putrajaya  12")).toBe("PUTRAJAYA 12");
    expect(formatPlate("tiada  kenderaan")).toBe("TIADA KENDERAAN");
    expect(formatPlate(null)).toBe("");
  });
});
