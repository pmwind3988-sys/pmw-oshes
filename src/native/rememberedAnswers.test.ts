import { beforeEach, describe, expect, it } from "vitest";
import { parseForm } from "./schema";
import { forgetAnswer, harvest, isPermitToWorkForm, matchSuggestions, recallAnswers, rememberAnswers, MAX_PER_FIELD } from "./rememberedAnswers";

/**
 * A supervisor who sends a permit from their phone gets the same contractor
 * names offered back next time — from this browser's own storage, never the server.
 */

const form = parseForm({
  pages: [
    {
      name: "page1",
      elements: [
        { type: "text", name: "location", title: "Location of work" },
        { type: "text", name: "icNumber", title: "IC No." },
        { type: "text", name: "supervisorPhone", title: "Phone", inputType: "tel" },
        { type: "text", name: "startDate", inputType: "date" },
        {
          type: "paneldynamic",
          name: "workPerformers",
          templateElements: [{ type: "text", name: "performerName", title: "Name of work performer" }],
        },
        { type: "dynamicmatrix", name: "crew", columns: [{ name: "contractor", title: "Contractor" }, { name: "passport", title: "Passport" }] },
      ],
    },
  ],
});
const elements = form.pages.flatMap((p) => p.elements);

const data = {
  location: "Boiler house",
  icNumber: "900101-01-1234",
  supervisorPhone: "0123456789",
  startDate: "2026-12-03",
  workPerformers: [{ performerName: "Ali bin Osman" }, { performerName: "Ah Meng" }],
  crew: [{ contractor: "ABC Scaffold", passport: "A1234567" }],
};

beforeEach(() => {
  const mem = new Map<string, string>();
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
    },
  };
});

describe("remembered answers", () => {
  it("keeps plain text answers, every repeater row and text table cells", () => {
    expect(harvest(elements, data)).toEqual([
      ["location", "Boiler house"],
      ["performerName", "Ali bin Osman"],
      ["performerName", "Ah Meng"],
      ["crew.contractor", "ABC Scaffold"],
    ]);
  });

  it("never keeps ID numbers, passports, phones or dates", () => {
    const keys = harvest(elements, data).map(([k]) => k);
    expect(keys).not.toContain("icNumber");
    expect(keys).not.toContain("supervisorPhone");
    expect(keys).not.toContain("startDate");
    expect(keys).not.toContain("crew.passport");
  });

  it("offers newest first, without duplicates, capped per field", () => {
    rememberAnswers("ptw", elements, data);
    rememberAnswers("ptw", elements, { workPerformers: [{ performerName: "ah meng" }, { performerName: "Kumar" }] });
    expect(recallAnswers("ptw", "performerName")).toEqual(["ah meng", "Kumar", "Ali bin Osman"]);

    for (let i = 0; i < MAX_PER_FIELD + 5; i++) rememberAnswers("ptw", elements, { location: `Site ${i}` });
    expect(recallAnswers("ptw", "location")).toHaveLength(MAX_PER_FIELD);
  });

  it("keeps each form's answers apart and can forget one", () => {
    rememberAnswers("ptw", elements, data);
    expect(recallAnswers("other-form", "location")).toEqual([]);
    forgetAnswer("ptw", "location", "Boiler house");
    expect(recallAnswers("ptw", "location")).toEqual([]);
  });

  it("does nothing when the browser blocks storage", () => {
    (globalThis as { window?: unknown }).window = {
      localStorage: { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => {} },
    };
    expect(() => rememberAnswers("ptw", elements, data)).not.toThrow();
    expect(recallAnswers("ptw", "location")).toEqual([]);
  });

  it("filters suggestions by what is typed", () => {
    expect(matchSuggestions(["Ali bin Osman", "Ah Meng", "Kumar"], "a")).toEqual(["Ali bin Osman", "Ah Meng", "Kumar"]);
    expect(matchSuggestions(["Ali bin Osman", "Ah Meng"], "meng")).toEqual(["Ah Meng"]);
    expect(matchSuggestions(["Ah Meng"], "Ah Meng")).toEqual([]);
  });

  it("is only switched on for the Permit To Work", () => {
    expect(isPermitToWorkForm("Permit To Work")).toBe(true);
    expect(isPermitToWorkForm("Form", "", "ptw")).toBe(true);
    expect(isPermitToWorkForm("PTW - Hot Work")).toBe(true);
    expect(isPermitToWorkForm("Hazard Report", "", "hazard-report")).toBe(false);
    expect(isPermitToWorkForm("Accident report", undefined, null)).toBe(false);
  });
});
