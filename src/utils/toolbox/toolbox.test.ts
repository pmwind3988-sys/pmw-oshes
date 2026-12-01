import { beforeEach, describe, expect, it } from "vitest";
import { TOOLBOX_TEXT, formatToolboxDateTime, readLang, readWorker, saveLang, saveWorker } from "./config";
import { signatureUrlOf, type ToolboxRow } from "./adminStore";
import { columnWidths, toolboxCsv } from "./export";

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => { data.delete(k); },
    setItem: (k, v) => { data.set(k, String(v)); },
  };
}

beforeEach(() => {
  Object.defineProperty(globalThis, "localStorage", { value: memoryStorage(), configurable: true });
});

const row = (over: Partial<ToolboxRow> = {}): ToolboxRow => ({
  id: "1",
  submittedAt: "2026-12-01T00:12:00Z",
  fullName: "Ahmad Faiz",
  passportNo: "",
  icNumber: "920314-08-5521",
  factory: "F2",
  toolboxType: "Electrical Toolbox",
  signatureUrl: "https://example.sharepoint.com/sites/oshes/Sig/a.png",
  ...over,
});

describe("formatToolboxDateTime", () => {
  it("shows dd/mm/yyyy h:mm AM/PM in Malaysia time", () => {
    expect(formatToolboxDateTime("2026-12-01T00:12:00Z")).toBe("01/12/2026 8:12 AM");
    expect(formatToolboxDateTime("2026-11-30T16:05:00Z")).toBe("01/12/2026 12:05 AM");
    expect(formatToolboxDateTime("2026-12-01T06:30:00Z")).toBe("01/12/2026 2:30 PM");
    expect(formatToolboxDateTime("nonsense")).toBe("");
  });
});

describe("device memory", () => {
  it("remembers name, passport and IC, and forgets on request", () => {
    expect(readWorker()).toBeNull();
    saveWorker({ fullName: "Siti", passportNo: "", icNumber: "990507" });
    expect(readWorker()).toEqual({ fullName: "Siti", passportNo: "", icNumber: "990507" });
    saveWorker(null);
    expect(readWorker()).toBeNull();
  });
  it("remembers the language", () => {
    expect(readLang()).toBeNull();
    saveLang("ms");
    expect(readLang()).toBe("ms");
  });
});

describe("texts", () => {
  it("has every English line in Malay too", () => {
    for (const key of Object.keys(TOOLBOX_TEXT.en)) expect(TOOLBOX_TEXT.ms[key as keyof typeof TOOLBOX_TEXT.ms]).toBeTruthy();
  });
});

describe("signatureUrlOf", () => {
  it("reads every shape the column hands back", () => {
    expect(signatureUrlOf({ Url: "https://x/a.png", Description: "Signature" })).toBe("https://x/a.png");
    expect(signatureUrlOf('{"serverUrl":"https://x","serverRelativeUrl":"/s/a.png"}')).toBe("https://x/s/a.png");
    expect(signatureUrlOf("https://x/a.png, Signature")).toBe("https://x/a.png");
    expect(signatureUrlOf(null)).toBe("");
  });
});

describe("exports", () => {
  it("writes all columns to CSV with the readable time", () => {
    const lines = toolboxCsv([row()]).split("\r\n");
    expect(lines[0]).toBe(["Submitted", "Full name", "Passport no.", "IC number", "Factory", "Toolbox type", "Signature"].map((h) => `"${h}"`).join(","));
    expect(lines[1]).toContain("01/12/2026 8:12 AM");
    expect(lines[1]).toContain("Electrical Toolbox");
  });
  it("sizes columns to their longest value", () => {
    const widths = columnWidths([row({ fullName: "A very long worker name indeed" })]);
    expect(widths[1]).toBe("A very long worker name indeed".length + 3);
    expect(widths).toHaveLength(7);
  });
});
