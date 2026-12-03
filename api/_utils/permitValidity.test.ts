import { describe, expect, it } from "vitest";

import {
  formatExpiry,
  isPermitExpired,
  parseValidityRule,
  readStartInstant,
  resolvePermitExpiry,
} from "./permitValidity.js";

const rule = { startField: "arrival", daysField: "days", bufferDays: 3 };

describe("parseValidityRule", () => {
  it("reads stored JSON and drops a rule with no start question", () => {
    expect(parseValidityRule('{"startField":"arrival","daysField":"days","bufferDays":3}')).toEqual(rule);
    expect(parseValidityRule('{"daysField":"days"}')).toBeNull();
    expect(parseValidityRule("not json")).toBeNull();
    expect(parseValidityRule("")).toBeNull();
  });

  it("treats a negative buffer as none", () => {
    expect(parseValidityRule({ startField: "a", bufferDays: -2 })?.bufferDays).toBe(0);
  });
});

describe("readStartInstant", () => {
  it("reads a UTC date column as written", () => {
    expect(readStartInstant("2026-10-27T22:24:00Z")?.toISOString()).toBe("2026-10-27T22:24:00.000Z");
  });

  it("reads a zoneless date-time as Malaysian time", () => {
    expect(readStartInstant("2026-10-28T06:24")?.toISOString()).toBe("2026-10-27T22:24:00.000Z");
  });

  it("reads a typed day/month/year with AM/PM", () => {
    expect(readStartInstant("28/10/2026 06:24 PM")?.toISOString()).toBe("2026-10-28T10:24:00.000Z");
  });

  it("reads a bare date as the start of that Malaysian day", () => {
    expect(readStartInstant("2026-10-28")?.toISOString()).toBe("2026-10-27T16:00:00.000Z");
  });

  it("gives up on nonsense", () => {
    expect(readStartInstant("soon")).toBeNull();
    expect(readStartInstant("31/02/2026")).toBeNull();
  });
});

describe("resolvePermitExpiry", () => {
  const fields = { arrival: "2026-10-27T22:24:00Z", days: "1" };

  it("adds No of Days and the buffer to the start", () => {
    // 28 Oct 6:24 AM + 1 day + 3 buffer = 1 Nov 6:24 AM, Malaysian time.
    expect(formatExpiry(resolvePermitExpiry(rule, fields)!)).toBe("1 Nov 2026, 6:24 AM");
  });

  it("counts a blank day count as zero days", () => {
    expect(formatExpiry(resolvePermitExpiry(rule, { arrival: fields.arrival })!)).toBe("31 Oct 2026, 6:24 AM");
  });

  it("never expires without a readable start", () => {
    expect(resolvePermitExpiry(rule, { days: "1" })).toBeNull();
    expect(resolvePermitExpiry(null, fields)).toBeNull();
    expect(isPermitExpired(rule, { arrival: "" }, new Date("2099-01-01"))).toBe(false);
  });

  it("is expired only once the instant has passed", () => {
    expect(isPermitExpired(rule, fields, new Date("2026-10-31T22:23:00Z"))).toBe(false);
    expect(isPermitExpired(rule, fields, new Date("2026-10-31T22:25:00Z"))).toBe(true);
  });
});

describe("formatExpiry", () => {
  it("shows noon and midnight as 12", () => {
    expect(formatExpiry(new Date("2026-10-28T04:00:00Z"))).toBe("28 Oct 2026, 12:00 PM");
    expect(formatExpiry(new Date("2026-10-27T16:05:00Z"))).toBe("28 Oct 2026, 12:05 AM");
  });
});
