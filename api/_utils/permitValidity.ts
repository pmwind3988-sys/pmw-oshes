/**
 * permitValidity.ts — when a submission stops being valid as a whole.
 *
 * A permit to work is valid from its start (the "Estimated Date Time of
 * Arrival" question) for as many days as its "No of Days" answer says. An
 * administrator may allow a few buffer days on top. Once that instant passes,
 * a permit still waiting on a layer is **Expired**: its review links stop
 * working, nobody can sign it in the app, and the portal shows it as Expired.
 *
 * The rule lives on the form's own `Master Form` row, in the `ValidityRule`
 * column, as JSON. It is set from Manage in this app, not from the form
 * builder, so republishing the form does not wipe it.
 *
 * Browser-safe on purpose: the portal and the evaluation page import it too, so
 * the date the details page shows and the date the server enforces are worked
 * out by the same code.
 *
 * An answer that cannot be read means **no expiry**. Locking a permit out
 * because one answer was blank would strand work nobody could fix.
 */

/** Master Form column holding the rule. */
export const VALIDITY_RULE_COLUMN = "ValidityRule";

const MALAYSIA_UTC_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DMY_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,T]+(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?)?$/;
const LOCAL_DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/;
const EXPLICIT_TIMEZONE_RE = /(?:z|[+-]\d{2}:?\d{2})$/i;

export interface ValidityRule {
  /** Question carrying the start date (or date and time). */
  startField: string;
  /** Question carrying how many days the permit runs. Blank means 0. */
  daysField?: string;
  /** Extra days allowed after the permit ends. */
  bufferDays?: number;
}

/** Reads the stored JSON, or `null` when there is no usable rule. */
export function parseValidityRule(value: unknown): ValidityRule | null {
  let raw: unknown = value;
  if (typeof raw === "string") {
    if (!raw.trim()) return null;
    try { raw = JSON.parse(raw); } catch { return null; }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const startField = typeof record.startField === "string" ? record.startField.trim() : "";
  if (!startField) return null;
  const daysField = typeof record.daysField === "string" ? record.daysField.trim() : "";
  const buffer = Number(record.bufferDays);
  return {
    startField,
    ...(daysField ? { daysField } : {}),
    bufferDays: Number.isFinite(buffer) && buffer > 0 ? Math.trunc(buffer) : 0,
  };
}

export function serializeValidityRule(rule: ValidityRule | null): string {
  return rule ? JSON.stringify(parseValidityRule(rule)) : "";
}

function answerToText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value !== "object" || Array.isArray(value)) return "";
  const record = value as Record<string, unknown>;
  for (const key of ["value", "Value", "text", "Text", "displayValue", "DisplayValue"]) {
    const next = record[key];
    if (typeof next === "string" && next.trim()) return next.trim();
  }
  return "";
}

/** A Malaysian wall-clock reading turned into a real instant. */
function malaysiaInstant(year: number, month: number, day: number, hour = 0, minute = 0): Date | null {
  const ms = Date.UTC(year, month - 1, day, hour, minute) - MALAYSIA_UTC_OFFSET_MS;
  const check = new Date(ms + MALAYSIA_UTC_OFFSET_MS);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return new Date(ms);
}

/**
 * The instant a start answer names. A bare date is the start of that Malaysian
 * day; a value with a zone (how SharePoint stores date columns) is taken as
 * written; a zoneless date-time is read as Malaysian time, as is a typed
 * `28/10/2026 06:24 AM`.
 */
export function readStartInstant(value: unknown): Date | null {
  const text = answerToText(value);
  if (!text) return null;

  const dateOnly = text.match(DATE_ONLY_RE);
  if (dateOnly) return malaysiaInstant(Number(dateOnly[1]), Number(dateOnly[2]), Number(dateOnly[3]));

  const dmy = text.match(DMY_RE);
  if (dmy) {
    let hour = dmy[4] ? Number(dmy[4]) : 0;
    const minute = dmy[5] ? Number(dmy[5]) : 0;
    const meridiem = dmy[6]?.toLowerCase();
    if (meridiem === "pm" && hour < 12) hour += 12;
    if (meridiem === "am" && hour === 12) hour = 0;
    return malaysiaInstant(Number(dmy[3]), Number(dmy[2]), Number(dmy[1]), hour, minute);
  }

  if (!EXPLICIT_TIMEZONE_RE.test(text)) {
    const local = text.match(LOCAL_DATETIME_RE);
    return local
      ? malaysiaInstant(Number(local[1]), Number(local[2]), Number(local[3]), Number(local[4]), Number(local[5]))
      : null;
  }
  const time = Date.parse(text);
  return Number.isNaN(time) ? null : new Date(time);
}

function readDays(value: unknown): number {
  const days = Number(answerToText(value));
  return Number.isFinite(days) && days > 0 ? days : 0;
}

/**
 * When this submission expires: start + No of Days + buffer days, counted in
 * whole 24-hour days. `null` when there is no rule or the start is unreadable.
 */
export function resolvePermitExpiry(
  rule: ValidityRule | null | undefined,
  fields: Record<string, unknown> | undefined,
): Date | null {
  if (!rule?.startField) return null;
  const start = readStartInstant(fields?.[rule.startField]);
  if (!start) return null;
  const days = rule.daysField ? readDays(fields?.[rule.daysField]) : 0;
  return new Date(start.getTime() + (days + (rule.bufferDays ?? 0)) * DAY_MS);
}

export function isPermitExpired(
  rule: ValidityRule | null | undefined,
  fields: Record<string, unknown> | undefined,
  now: Date = new Date(),
): boolean {
  const expiresAt = resolvePermitExpiry(rule, fields);
  return expiresAt !== null && expiresAt.getTime() < now.getTime();
}

/** "1 Nov 2026, 6:24 AM" in Malaysian time, whatever the viewer's clock says. */
export function formatExpiry(date: Date): string {
  const local = new Date(date.getTime() + MALAYSIA_UTC_OFFSET_MS);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const hour24 = local.getUTCHours();
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const minute = String(local.getUTCMinutes()).padStart(2, "0");
  return `${local.getUTCDate()} ${months[local.getUTCMonth()]} ${local.getUTCFullYear()}, ${hour12}:${minute} ${hour24 < 12 ? "AM" : "PM"}`;
}

/**
 * When a permit's own term ends: its start plus "No of Days", in whole 24-hour
 * days, **without** the admin's buffer days. This is the date someone filling
 * in or signing the permit means by "valid until"; the buffer is only grace
 * before the app locks it.
 *
 * `null` until both answers are usable, so nothing is guessed from half a form.
 */
export function estimatePermitEnd(startValue: unknown, daysValue: unknown): Date | null {
  const start = readStartInstant(startValue);
  const days = readDays(daysValue);
  if (!start || days <= 0) return null;
  return new Date(start.getTime() + days * DAY_MS);
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "Saturday, 5 Dec 2026, 6:28 AM" in Malaysian time. */
export function formatExpiryWithDay(date: Date): string {
  const local = new Date(date.getTime() + MALAYSIA_UTC_OFFSET_MS);
  return `${WEEKDAYS[local.getUTCDay()]}, ${formatExpiry(date)}`;
}

/** The Malaysian wall-clock reading a date-and-time input takes: "2026-12-05T06:28". */
export function toMalaysiaDateTimeLocal(date: Date): string {
  const local = new Date(date.getTime() + MALAYSIA_UTC_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}T${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`;
}
