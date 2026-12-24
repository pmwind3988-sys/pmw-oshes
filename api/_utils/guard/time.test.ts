import { describe, expect, it } from "vitest";
import { displayMyt, exitValueFor, guardEntryIso, realTimeOfExit, wallClockAsUtc } from "./time.js";

const now = new Date("2026-12-04T07:50:00Z"); // 15:50 MYT

describe("guard time conventions", () => {
  it("writes exit in true UTC for both tables, as Dataverse's own form does", () => {
    // Real contractor record (2026-12-09): entry "09:10:00Z" (wall clock), guard exit "01:16:00Z" (= 09:16 MYT).
    expect(wallClockAsUtc(now)).toBe("2026-12-04T15:50:00Z");
    expect(exitValueFor("contractor", now)).toBe("2026-12-04T07:50:00Z");
    expect(exitValueFor("visitor", now)).toBe("2026-12-04T07:50:00Z");
  });

  it("writes whole seconds only, as Dataverse stores them", () => {
    const withMs = new Date("2026-12-04T07:50:42.789Z");
    expect(exitValueFor("contractor", withMs)).toBe("2026-12-04T07:50:42Z");
    expect(exitValueFor("visitor", withMs)).toBe("2026-12-04T07:50:42Z");
  });

  it("recovers the real time of a stored exit", () => {
    expect(realTimeOfExit("contractor", "2026-12-04T07:50:00.000Z").toISOString()).toBe("2026-12-04T07:50:00.000Z");
    expect(realTimeOfExit("visitor", "2026-12-04T07:50:00.000Z").toISOString()).toBe("2026-12-04T07:50:00.000Z");
  });

  it("displays Malaysia local time", () => {
    expect(displayMyt("contractor", "entry", "2026-12-04T15:46:00Z")).toBe("04/12/2026 15:46");
    expect(displayMyt("contractor", "exit", "2026-12-04T07:50:00Z")).toBe("04/12/2026 15:50");
    // The real record: entry 09:10 and exit 09:16 Malaysia time.
    expect(displayMyt("contractor", "entry", "2026-12-09T09:10:00Z")).toBe("09/12/2026 09:10");
    expect(displayMyt("contractor", "exit", "2026-12-09T01:16:00Z")).toBe("09/12/2026 09:16");
    expect(displayMyt("contractor", "created", "2026-12-04T07:50:00Z")).toBe("04/12/2026 15:50");
    expect(displayMyt("visitor", "entry", "2026-12-04T06:38:00Z")).toBe("04/12/2026 14:38");
    expect(displayMyt("visitor", "exit", "2026-12-04T23:30:00Z")).toBe("05/12/2026 07:30");
  });

  it("is empty for missing or invalid values", () => {
    expect(displayMyt("visitor", "exit", null)).toBe("");
    expect(displayMyt("visitor", "exit", "nonsense")).toBe("");
  });
});

describe("guard page entry time", () => {
  const created = "2026-12-24T05:48:33Z"; // 13:48 MYT

  it("keeps the form's time when it is within an hour of the saved time", () => {
    expect(guardEntryIso("contractor", "2026-12-24T13:39:00Z", created)).toBe("2026-12-24T05:39:00.000Z");
    expect(guardEntryIso("visitor", "2026-12-24T05:39:00Z", created)).toBe("2026-12-24T05:39:00.000Z");
    // Exactly one hour is kept; a minute more is not.
    expect(guardEntryIso("visitor", "2026-12-24T04:00:00Z", "2026-12-24T05:00:00Z")).toBe("2026-12-24T04:00:00.000Z");
    expect(guardEntryIso("visitor", "2026-12-24T03:59:00Z", "2026-12-24T05:00:00Z")).toBe("2026-12-24T05:00:00.000Z");
  });

  it("uses the saved time when the form's time is over an hour off, either way", () => {
    // Real records: the form sent the day before, nine days before, and almost a day after.
    expect(guardEntryIso("contractor", "2026-12-23T17:52:00Z", created)).toBe("2026-12-24T05:48:33.000Z");
    expect(guardEntryIso("contractor", "2026-12-15T13:05:00Z", created)).toBe("2026-12-24T05:48:33.000Z");
    expect(guardEntryIso("contractor", "2026-12-23T16:06:00Z", "2026-12-22T08:36:37Z")).toBe("2026-12-22T08:36:37.000Z");
    expect(guardEntryIso("visitor", "2026-12-16T04:04:00Z", "2026-12-17T00:47:45Z")).toBe("2026-12-17T00:47:45.000Z");
  });

  it("falls back to whichever time exists", () => {
    expect(guardEntryIso("contractor", null, created)).toBe("2026-12-24T05:48:33.000Z");
    expect(guardEntryIso("contractor", "2026-12-24T13:39:00Z", undefined)).toBe("2026-12-24T05:39:00.000Z");
    expect(guardEntryIso("visitor", "", null)).toBeNull();
  });
});

describe("guard look-back window", () => {
  it("starts at Malaysia midnight six days before today", async () => {
    const { guardWindowStart, mytToday } = await import("./time.js");
    // 23:30 MYT on 4 Dec is still 4 Dec; 00:30 MYT on 5 Dec is the next day.
    expect(mytToday(new Date("2026-12-04T15:30:00Z"))).toBe("2026-12-04");
    expect(mytToday(new Date("2026-12-04T16:30:00Z"))).toBe("2026-12-05");
    expect(guardWindowStart(new Date("2026-12-04T07:50:00Z")).toISOString()).toBe("2026-11-27T16:00:00.000Z");
  });
});

describe("displayMyt12", () => {
  it("shows Malaysia time on a 12-hour clock", async () => {
    const { displayMyt12 } = await import("./time.js");
    // Contractor entry is stored as wall clock; exits are true UTC (+8 h).
    expect(displayMyt12("contractor", "entry", "2026-12-04T00:05:00Z")).toBe("04/12/2026 12:05 AM");
    expect(displayMyt12("contractor", "entry", "2026-12-04T12:30:00Z")).toBe("04/12/2026 12:30 PM");
    expect(displayMyt12("contractor", "exit", "2026-12-04T13:16:00Z")).toBe("04/12/2026 9:16 PM");
    expect(displayMyt12("visitor", "exit", null)).toBe("");
    expect(displayMyt12("visitor", "exit", "nonsense")).toBe("");
  });
});
