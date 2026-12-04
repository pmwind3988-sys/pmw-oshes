import { describe, expect, it } from "vitest";
import { displayMyt, exitValueFor, realTimeOfExit, wallClockAsUtc } from "./time.js";

const now = new Date("2026-12-04T07:50:00Z"); // 15:50 MYT

describe("guard time conventions", () => {
  it("writes exit in each table's own convention", () => {
    expect(wallClockAsUtc(now)).toBe("2026-12-04T15:50:00Z");
    expect(exitValueFor("contractor", now)).toBe("2026-12-04T15:50:00Z");
    expect(exitValueFor("visitor", now)).toBe("2026-12-04T07:50:00Z");
  });

  it("writes whole seconds only, as Dataverse stores them", () => {
    const withMs = new Date("2026-12-04T07:50:42.789Z");
    expect(exitValueFor("contractor", withMs)).toBe("2026-12-04T15:50:42Z");
    expect(exitValueFor("visitor", withMs)).toBe("2026-12-04T07:50:42Z");
  });

  it("recovers the real time of a stored exit", () => {
    expect(realTimeOfExit("contractor", "2026-12-04T15:50:00.000Z").toISOString()).toBe("2026-12-04T07:50:00.000Z");
    expect(realTimeOfExit("visitor", "2026-12-04T07:50:00.000Z").toISOString()).toBe("2026-12-04T07:50:00.000Z");
  });

  it("displays Malaysia local time", () => {
    expect(displayMyt("contractor", "entry", "2026-12-04T15:46:00Z")).toBe("04/12/2026 15:46");
    expect(displayMyt("contractor", "exit", "2026-12-04T15:50:00Z")).toBe("04/12/2026 15:50");
    expect(displayMyt("contractor", "created", "2026-12-04T07:50:00Z")).toBe("04/12/2026 15:50");
    expect(displayMyt("visitor", "entry", "2026-12-04T06:38:00Z")).toBe("04/12/2026 14:38");
    expect(displayMyt("visitor", "exit", "2026-12-04T23:30:00Z")).toBe("05/12/2026 07:30");
  });

  it("is empty for missing or invalid values", () => {
    expect(displayMyt("visitor", "exit", null)).toBe("");
    expect(displayMyt("visitor", "exit", "nonsense")).toBe("");
  });
});
