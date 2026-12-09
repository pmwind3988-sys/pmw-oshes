import type { GuardKind } from "./gates.js";

const MYT_OFFSET_MS = 8 * 60 * 60 * 1000;

/** ISO with Z and whole seconds, the precision Dataverse keeps. */
function wholeSecondsIso(d: Date): string {
  return d.toISOString().replace(/\.\d+Z$/, "Z");
}

/** Malaysia wall-clock written as if it were UTC (now + 8 h), ISO with Z, whole seconds. */
export function wallClockAsUtc(now: Date): string {
  return wholeSecondsIso(new Date(now.getTime() + MYT_OFFSET_MS));
}

/**
 * Exit value: true UTC for both tables. Guards' exits made in Dataverse's own
 * form are stored this way (verified on a real contractor record, 2026-12-09:
 * entry "09:10:00Z" as Malaysia wall clock, exit "01:16:00Z" = 09:16 MYT).
 * Only the contractor *entry*, written by the arrival form, is wall clock.
 */
export function exitValueFor(_kind: GuardKind, now: Date): string {
  return wholeSecondsIso(now);
}

/** The real instant behind a stored exit value (always true UTC). */
export function realTimeOfExit(_kind: GuardKind, stored: string): Date {
  return new Date(new Date(stored).getTime());
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** How many Malaysia days (today included) the guard page can look back. */
export const GUARD_LOOKBACK_DAYS = 7;

/** Today's Malaysia date as YYYY-MM-DD. */
export function mytToday(now: Date): string {
  return new Date(now.getTime() + MYT_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * The oldest instant the guard page may see: Malaysia midnight at the start of
 * the earliest look-back day (6 days before today).
 */
export function guardWindowStart(now: Date): Date {
  const todayMidnightMyt = Date.parse(`${mytToday(now)}T00:00:00Z`) - MYT_OFFSET_MS;
  return new Date(todayMidnightMyt - (GUARD_LOOKBACK_DAYS - 1) * DAY_MS);
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Malaysia local time as DD/MM/YYYY HH:mm, or "" when absent/invalid. */
export function displayMyt(
  kind: GuardKind,
  column: "entry" | "exit" | "created",
  stored: string | null,
): string {
  if (!stored) return "";
  const t = new Date(stored).getTime();
  if (Number.isNaN(t)) return "";
  // Only the contractor entry is Malaysia wall clock stored as UTC; the rest is true UTC.
  const alreadyWallClock = kind === "contractor" && column === "entry";
  const d = new Date(alreadyWallClock ? t : t + MYT_OFFSET_MS);
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
