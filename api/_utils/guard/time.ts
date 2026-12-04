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

/** Exit value in the same convention as that table's entry time. */
export function exitValueFor(kind: GuardKind, now: Date): string {
  return kind === "contractor" ? wallClockAsUtc(now) : wholeSecondsIso(now);
}

/** The real instant behind a stored exit value. */
export function realTimeOfExit(kind: GuardKind, stored: string): Date {
  const t = new Date(stored).getTime();
  return new Date(kind === "contractor" ? t - MYT_OFFSET_MS : t);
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
  // Contractor entry/exit are already Malaysia wall-clock stored as UTC.
  const alreadyWallClock = kind === "contractor" && column !== "created";
  const d = new Date(alreadyWallClock ? t : t + MYT_OFFSET_MS);
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
