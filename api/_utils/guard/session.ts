import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * The guard page's login: one shared password, a signed cookie that lasts a
 * shift, and a brake that slows anyone guessing the password.
 */
const COOKIE_NAME = "guard_session";
const SESSION_MS = 12 * 60 * 60 * 1000;
const COOKIE_ATTRS = "HttpOnly; Secure; SameSite=Strict; Path=/api/guard";

function sha256(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/** Constant time: compares fixed-length digests so length does not leak. */
export function checkPassword(input: string, expected: string): boolean {
  return timingSafeEqual(sha256(input), sha256(expected));
}

/** Changing the secret or the password changes the key, so old cookies die. */
function sign(expMs: string, secret: string, password: string): string {
  const key = createHmac("sha256", secret).update(password).digest();
  return createHmac("sha256", key).update(expMs).digest("base64url");
}

export function issueSession(secret: string, password: string, now: Date): string {
  const expMs = String(now.getTime() + SESSION_MS);
  return `${expMs}.${sign(expMs, secret, password)}`;
}

export function readSession(
  cookieHeader: string | undefined,
  secret: string,
  password: string,
  now: Date,
): boolean {
  if (!cookieHeader) return false;
  const pair = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${COOKIE_NAME}=`));
  if (!pair) return false;

  const parts = pair.slice(COOKIE_NAME.length + 1).split(".");
  if (parts.length !== 2) return false;
  const [expMs, signature] = parts;
  if (!/^\d+$/.test(expMs)) return false;

  const expected = Buffer.from(sign(expMs, secret, password));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return false;

  return Number(expMs) >= now.getTime();
}

export function sessionCookie(value: string): string {
  return `${COOKIE_NAME}=${value}; ${COOKIE_ATTRS}; Max-Age=${SESSION_MS / 1000}`;
}

export function clearedCookie(): string {
  return `${COOKIE_NAME}=; ${COOKIE_ATTRS}; Max-Age=0`;
}

/**
 * Per-address failure counter, kept in memory. The `max`th failure inside
 * `windowMs` blocks that address for `windowMs`, counted from that failure.
 */
export function createLoginBrake(opts: { max?: number; windowMs?: number } = {}): {
  blocked(ip: string, now: number): boolean;
  fail(ip: string, now: number): void;
  succeed(ip: string): void;
} {
  const max = opts.max ?? 5;
  const windowMs = opts.windowMs ?? 300_000;
  const failures = new Map<string, number[]>();
  const blockedUntil = new Map<string, number>();

  return {
    blocked(ip, now) {
      const until = blockedUntil.get(ip);
      if (until === undefined) return false;
      if (now < until) return true;
      blockedUntil.delete(ip);
      return false;
    },
    fail(ip, now) {
      const recent = (failures.get(ip) ?? []).filter((at) => now - at < windowMs);
      recent.push(now);
      if (recent.length >= max) {
        blockedUntil.set(ip, now + windowMs);
        failures.delete(ip);
      } else {
        failures.set(ip, recent);
      }
    },
    succeed(ip) {
      failures.delete(ip);
      blockedUntil.delete(ip);
    },
  };
}
