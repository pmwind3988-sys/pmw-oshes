import { describe, expect, it } from "vitest";
import {
  checkPassword,
  clearedCookie,
  createLoginBrake,
  issueSession,
  readSession,
  sessionCookie,
} from "./session.js";

const SECRET = "s".repeat(32);
const PASSWORD = "correct horse";
const HOUR = 60 * 60 * 1000;
const NOW = new Date("2026-12-04T00:00:00Z");

function header(value: string): string {
  return `other=1; guard_session=${value}; theme=dark`;
}

describe("checkPassword", () => {
  it("accepts only the exact password", () => {
    expect(checkPassword("abc", "abc")).toBe(true);
    expect(checkPassword("abd", "abc")).toBe(false);
    expect(checkPassword("", "abc")).toBe(false);
  });
});

describe("guard session", () => {
  it("accepts a valid cookie", () => {
    const v = issueSession(SECRET, PASSWORD, NOW);
    expect(readSession(header(v), SECRET, PASSWORD, new Date(NOW.getTime() + HOUR))).toBe(true);
  });

  it("accepts at exactly 12 h and rejects at 12 h + 1 ms", () => {
    const v = issueSession(SECRET, PASSWORD, NOW);
    expect(readSession(header(v), SECRET, PASSWORD, new Date(NOW.getTime() + 12 * HOUR))).toBe(true);
    expect(readSession(header(v), SECRET, PASSWORD, new Date(NOW.getTime() + 12 * HOUR + 1))).toBe(false);
  });

  it("rejects a tampered hmac or expiry", () => {
    const v = issueSession(SECRET, PASSWORD, NOW);
    const [exp, mac] = v.split(".");
    const mid = Math.floor(mac.length / 2);
    const flipped = mac.slice(0, mid) + (mac[mid] === "A" ? "B" : "A") + mac.slice(mid + 1);
    expect(readSession(header(`${exp}.${flipped}`), SECRET, PASSWORD, NOW)).toBe(false);
    expect(readSession(header(`${Number(exp) + 1}.${mac}`), SECRET, PASSWORD, NOW)).toBe(false);
  });

  it("rejects when the password or secret changed", () => {
    const v = issueSession(SECRET, PASSWORD, NOW);
    expect(readSession(header(v), SECRET, "new password", NOW)).toBe(false);
    expect(readSession(header(v), "t".repeat(32), PASSWORD, NOW)).toBe(false);
  });

  it("rejects missing or malformed cookies", () => {
    expect(readSession(undefined, SECRET, PASSWORD, NOW)).toBe(false);
    expect(readSession("a=b", SECRET, PASSWORD, NOW)).toBe(false);
    expect(readSession("guard_session=junk", SECRET, PASSWORD, NOW)).toBe(false);
  });

  it("builds the cookie strings", () => {
    expect(sessionCookie("v")).toBe("guard_session=v; HttpOnly; Secure; SameSite=Strict; Path=/api/guard; Max-Age=43200");
    expect(clearedCookie()).toBe("guard_session=; HttpOnly; Secure; SameSite=Strict; Path=/api/guard; Max-Age=0");
  });
});

describe("login brake", () => {
  it("blocks after 5 failures until 300,000 ms pass", () => {
    const b = createLoginBrake();
    for (let i = 0; i < 4; i++) b.fail("1.1.1.1", 1000);
    expect(b.blocked("1.1.1.1", 1000)).toBe(false);
    b.fail("1.1.1.1", 1000);
    expect(b.blocked("1.1.1.1", 1000 + 299_999)).toBe(true);
    expect(b.blocked("1.1.1.1", 1000 + 300_000)).toBe(false);
    expect(b.blocked("2.2.2.2", 1000)).toBe(false);
  });

  it("locks out for the full window after the 5th failure, however spread out", () => {
    const b = createLoginBrake();
    for (const at of [0, 1, 2, 3]) b.fail("ip", at);
    b.fail("ip", 299_000);
    expect(b.blocked("ip", 299_000)).toBe(true);
    expect(b.blocked("ip", 300_000)).toBe(true);
    expect(b.blocked("ip", 299_000 + 299_999)).toBe(true);
    expect(b.blocked("ip", 299_000 + 300_000)).toBe(false);
  });

  it("succeed resets the count", () => {
    const b = createLoginBrake();
    for (let i = 0; i < 5; i++) b.fail("ip", 0);
    expect(b.blocked("ip", 1)).toBe(true);
    b.succeed("ip");
    expect(b.blocked("ip", 1)).toBe(false);
  });

  it("honours custom limits", () => {
    const b = createLoginBrake({ max: 2, windowMs: 10 });
    b.fail("ip", 0);
    b.fail("ip", 0);
    expect(b.blocked("ip", 5)).toBe(true);
    expect(b.blocked("ip", 10)).toBe(false);
  });
});
