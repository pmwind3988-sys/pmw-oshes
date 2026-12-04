/**
 * The Permit To Work's own term, worked out while people fill it in.
 *
 * - On the form, once "Estimated Date Time of Arrival" and "No of Days" both
 *   have answers, a line under No of Days says when the permit would end.
 * - On layer 1, "PTW VALID TILL" opens already holding that end, which the
 *   reviewer can still change.
 *
 * Questions are found by name first (the SharePoint columns the builder made:
 * `estimatedDateTimeOfArrival`, `noOfDays`, `PTW_VALID_TILL`) and by title
 * second, so a retitled or re-created question still works. The end is
 * start + days, the count the app's expiry uses, without the admin's buffer.
 */

import type { NativeElement } from "../native/schema";
import { estimatePermitEnd } from "../../api/_utils/permitValidity";

const compact = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

function find(questions: NativeElement[], names: string[], titleRe: RegExp): NativeElement | undefined {
  return (
    questions.find((q) => names.includes(compact(q.name))) ??
    questions.find((q) => titleRe.test(q.title))
  );
}

export interface PermitTermFields {
  start: string;
  days: string;
}

/** The arrival and No of Days questions, or `null` when the form has not got both. */
export function findPermitTermFields(questions: NativeElement[]): PermitTermFields | null {
  const start = find(questions, ["estimateddatetimeofarrival"], /date\s*(and\s*)?time\s*of\s*arrival/i);
  const days = find(questions, ["noofdays", "numberofdays"], /^\s*(no\.?|number)\s*of\s*days\s*$/i);
  return start?.name && days?.name ? { start: start.name, days: days.name } : null;
}

/** Layer 1's "PTW VALID TILL" (or "valid until") date or date-and-time question. */
export function findValidTillField(questions: NativeElement[]): NativeElement | null {
  const q = find(questions, ["ptwvalidtill", "ptwvaliduntil", "validtill", "validuntil"], /valid\s*(till|until)/i);
  return q?.name && q.kind === "text" && (q.inputType === "datetime-local" || q.inputType === "date") ? q : null;
}

/** When the permit these answers describe ends, or `null` until both are filled. */
export function permitEndFrom(
  fields: PermitTermFields | null,
  answers: Record<string, unknown> | null | undefined,
): Date | null {
  if (!fields || !answers) return null;
  return estimatePermitEnd(answers[fields.start], answers[fields.days]);
}

/**
 * The same end, read straight off a stored submission. Its SharePoint columns
 * carry the question names, so they are matched the way `find` matches names.
 */
export function permitEndFromRecord(record: Record<string, unknown> | null | undefined): { end: Date; days: number } | null {
  if (!record) return null;
  const key = (names: string[]) => Object.keys(record).find((k) => names.includes(compact(k)));
  const startKey = key(["estimateddatetimeofarrival"]);
  const daysKey = key(["noofdays", "numberofdays"]);
  if (!startKey || !daysKey) return null;
  const end = estimatePermitEnd(record[startKey], record[daysKey]);
  return end ? { end, days: Number(record[daysKey]) } : null;
}
