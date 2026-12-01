import { beforeEach, describe, expect, it } from "vitest";
import {
  TOOLBOX_TEXT, formatToolboxDateTime, fromMytLocalInput, readLang, readWorker, saveLang, saveWorker, toMytLocalInput,
} from "./config";
import { passportIcOf, signatureUrlOf, type ToolboxRow } from "./adminStore";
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
  passportIc: "920314-08-5521",
  factory: "F2",
  toolboxType: "Electrical Toolbox",
  sessionAt: "2026-12-01T01:00:00Z",
  conductedBy: "En. Rahman",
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

describe("Malaysia-time date boxes", () => {
  it("round-trips a datetime-local value as Malaysia time", () => {
    expect(fromMytLocalInput("2026-12-01T09:00")).toBe("2026-12-01T01:00:00.000Z");
    expect(toMytLocalInput("2026-12-01T01:00:00Z")).toBe("2026-12-01T09:00");
    expect(fromMytLocalInput("")).toBe("");
    expect(toMytLocalInput("")).toBe("");
  });
});

describe("device memory", () => {
  it("remembers name and passport / IC, and forgets on request", () => {
    expect(readWorker()).toBeNull();
    saveWorker({ fullName: "Siti", passportIc: "990507" });
    expect(readWorker()).toEqual({ fullName: "Siti", passportIc: "990507" });
    saveWorker(null);
    expect(readWorker()).toBeNull();
  });
  it("reads what was saved before passport and IC were one answer", () => {
    localStorage.setItem("oshes.toolbox.worker", JSON.stringify({ fullName: "Siti", passportNo: "", icNumber: "990507" }));
    expect(readWorker()).toEqual({ fullName: "Siti", passportIc: "990507" });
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

describe("passportIcOf", () => {
  it("prefers the combined answer and joins the old ones on older rows", () => {
    expect(passportIcOf({ PassportIC: "A123", PassportNo: "x" })).toBe("A123");
    expect(passportIcOf({ PassportNo: "A123", ICNumber: "990507" })).toBe("A123 / 990507");
    expect(passportIcOf({ ICNumber: "990507" })).toBe("990507");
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
    expect(lines[0]).toBe(
      ["Submitted", "Full name", "Passport / IC no.", "Factory", "Toolbox type", "Date & time", "Conducted by", "Signature"].map((h) => `"${h}"`).join(","),
    );
    expect(lines[1]).toContain("01/12/2026 8:12 AM");
    expect(lines[1]).toContain("01/12/2026 9:00 AM");
    expect(lines[1]).toContain("En. Rahman");
    expect(lines[1]).toContain("Electrical Toolbox");
  });
  it("sizes columns to their longest value", () => {
    const widths = columnWidths([row({ fullName: "A very long worker name indeed" })]);
    expect(widths[1]).toBe("A very long worker name indeed".length + 3);
    expect(widths).toHaveLength(8);
  });
});
