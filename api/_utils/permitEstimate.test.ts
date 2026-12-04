import { describe, expect, it } from "vitest";

import { estimatePermitEnd, formatExpiryWithDay, toMalaysiaDateTimeLocal } from "./permitValidity.js";

describe("estimatePermitEnd", () => {
  it("adds No of Days to the arrival, in whole days, with no buffer", () => {
    const end = estimatePermitEnd("2026-12-04T06:28", "1");
    expect(end && toMalaysiaDateTimeLocal(end)).toBe("2026-12-05T06:28");
  });

  it("reads the stored SharePoint form of the arrival (UTC)", () => {
    const end = estimatePermitEnd("2026-12-03T22:28:00Z", 3);
    expect(end && toMalaysiaDateTimeLocal(end)).toBe("2026-12-07T06:28");
  });

  it("waits for both answers", () => {
    expect(estimatePermitEnd("", "2")).toBeNull();
    expect(estimatePermitEnd("2026-12-04T06:28", "")).toBeNull();
    expect(estimatePermitEnd("2026-12-04T06:28", "0")).toBeNull();
  });
});

describe("formatExpiryWithDay", () => {
  it("names the day and uses AM/PM, in Malaysian time", () => {
    expect(formatExpiryWithDay(new Date("2026-12-05T06:28:00+08:00"))).toBe("Saturday, 5 Dec 2026, 6:28 AM");
    expect(formatExpiryWithDay(new Date("2026-12-06T18:05:00+08:00"))).toBe("Sunday, 6 Dec 2026, 6:05 PM");
  });
});
