import { describe, expect, it } from "vitest";
import { layerReminderDecision, nextReminderDueAt, permitValidTill } from "./layerReminder.js";

// Starts 1 Dec 2026 08:00 MYT, runs 3 days → valid till 4 Dec 08:00 MYT; buffer 3 days is ignored.
const rule = { startField: "arrival", daysField: "days", bufferDays: 3 };
const open = { arrival: "2026-12-01T08:00", days: "3", CurrentLayer: 3, FormStatus: "In Review" };
// Cron fires 00:00 UTC = 08:00 MYT.
const at = (day: number) => new Date(Date.UTC(2026, 11, day, 0, 0));
const firstSent = "2026-12-01T03:00:00.000Z";

describe("layer 3 last-day reminder", () => {
  it("sends once, on the valid-till day only, not after the buffer", () => {
    expect(permitValidTill(rule, open)?.toISOString()).toBe("2026-12-04T00:00:00.000Z");
    expect(layerReminderDecision(rule, open, at(2), firstSent)).toBe("wait");
    expect(layerReminderDecision(rule, open, at(3), firstSent)).toBe("wait");
    expect(layerReminderDecision(rule, open, at(4), firstSent)).toBe("send");
    expect(layerReminderDecision(rule, open, at(5), firstSent)).toBe("end");
  });

  it("does not repeat an email that already went out on the last day", () => {
    expect(layerReminderDecision(rule, open, at(4), "2026-12-03T23:00:00.000Z")).toBe("wait");
  });

  it("ends once layer 3 is decided or the form is closed", () => {
    expect(layerReminderDecision(rule, { ...open, L3_Status: "Approved" }, at(4))).toBe("end");
    expect(layerReminderDecision(rule, { ...open, FormStatus: "Cancelled" }, at(4))).toBe("end");
    expect(layerReminderDecision(rule, { ...open, CurrentLayer: 4 }, at(4))).toBe("end");
  });

  it("ends without a validity rule or a readable start", () => {
    expect(layerReminderDecision(null, open, at(4))).toBe("end");
    expect(layerReminderDecision(rule, { ...open, arrival: "" }, at(4))).toBe("end");
  });

  it("re-queues so the next daily run always finds it due", () => {
    expect(nextReminderDueAt(at(2))).toBe("2026-12-02T01:00:00.000Z");
  });
});
