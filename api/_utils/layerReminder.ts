/**
 * layerReminder.ts — the daily reminder for layer 3.
 *
 * Once layer 3's email has gone out, it is sent once more as a reminder on the
 * permit's own "valid till" day, if the step is still open. The daily cron
 * checks the queued entry each day and only sends on that day. The admin's buffer days are
 * not counted: they are grace before the app locks the permit, not part of its
 * term. Reminders also stop as soon as layer 3 is decided or the submission is
 * closed.
 *
 * A form with no validity rule, or a permit whose dates cannot be read, gets no
 * reminders: there is no end date to remind towards.
 */
import { isTerminalFormStatus, isTerminalLayerStatus } from "./layerItemAccess.js";
import { resolvePermitExpiry, type ValidityRule } from "./permitValidity.js";

/** The layer whose email repeats daily. */
export const REMINDER_LAYER = 3;

const MALAYSIA_UTC_OFFSET_MS = 8 * 60 * 60 * 1000;
/**
 * Short, so the next daily cron run always finds the entry due and can decide;
 * only the cron sends, so this never means hourly mail.
 */
const REMINDER_INTERVAL_MS = 60 * 60 * 1000;

export function nextReminderDueAt(now: Date = new Date()): string {
  return new Date(now.getTime() + REMINDER_INTERVAL_MS).toISOString();
}

function malaysiaDayKey(date: Date): string {
  return new Date(date.getTime() + MALAYSIA_UTC_OFFSET_MS).toISOString().slice(0, 10);
}

/** The permit's valid-till instant, without the buffer days. */
export function permitValidTill(
  rule: ValidityRule | null | undefined,
  fields: Record<string, unknown> | undefined,
): Date | null {
  if (!rule) return null;
  return resolvePermitExpiry({ ...rule, bufferDays: 0 }, fields);
}

/** Whether layer 3 is still open on this row. */
export function isReminderLayerOpen(fields: Record<string, unknown> | undefined): boolean {
  if (!fields) return false;
  if (isTerminalFormStatus(fields.FormStatus || fields.Status)) return false;
  if (isTerminalLayerStatus(fields[`L${REMINDER_LAYER}_Status`])) return false;
  const currentLayer = Number(fields.CurrentLayer || fields.CurrentApprovalLayer || 0);
  return !currentLayer || currentLayer === REMINDER_LAYER;
}

export type LayerReminderDecision = "send" | "wait" | "end";

/**
 * What to do with a queued reminder today. One reminder only, on the permit's
 * valid-till day (Malaysian calendar day): before it, wait; after it, or once
 * layer 3 is closed, end.
 */
export function layerReminderDecision(
  rule: ValidityRule | null | undefined,
  fields: Record<string, unknown> | undefined,
  now: Date = new Date(),
  /** When this layer's email last went out; no second email the same day. */
  lastSentAt?: string,
): LayerReminderDecision {
  if (!isReminderLayerOpen(fields)) return "end";
  const validTill = permitValidTill(rule, fields);
  if (!validTill) return "end";
  const today = malaysiaDayKey(now);
  const lastDay = malaysiaDayKey(validTill);
  if (today < lastDay) return "wait";
  if (today > lastDay) return "end";
  const sent = lastSentAt ? new Date(lastSentAt) : null;
  const sentToday = sent && !Number.isNaN(sent.getTime()) && malaysiaDayKey(sent) === today;
  return sentToday ? "wait" : "send";
}
