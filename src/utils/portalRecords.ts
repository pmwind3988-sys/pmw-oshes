import { resolvePermitExpiry } from "../../api/_utils/permitValidity";
import type {
  CatalogueEntry,
  LayerConfigItem,
  PortalChainStep,
  PortalRecord,
  PortalStatus,
  SeverityTone,
  Submission,
} from "../types";
import type { StatFilter } from "../types";
import { describeWorkflow } from "./formWorkflow";
import { routedAssigneeEmail } from "./layerAssignees";
import { layerRoleLabel, displayName, firstName, normalizeEmail, type PeopleDirectory } from "./portalPeople";
import { formatAgo, formatHours, hoursBetween, parseDate } from "./portalTime";
import { formatDisplayDayMonthTime } from "./displayDateTime";
import { coerceFieldDisplayText, isPlaceholderDisplayValue } from "./submissionDisplay";
import { malaysiaDateKey } from "./referenceNumber";
import { malaysiaDateStamp } from "./malaysiaTime";

function normalizeFieldKey(key: string): string {
  return key.replace(/_x[0-9a-f]{4}_/gi, "").replace(/[^a-z0-9]/gi, "").toLowerCase();
}

/** First non-placeholder value whose normalized key contains one of the hints. */
function findField(data: Record<string, unknown>, hints: string[]): string {
  for (const [key, value] of Object.entries(data)) {
    const normalized = normalizeFieldKey(key);
    if (!hints.some((hint) => normalized.includes(hint))) continue;
    const text = coerceFieldDisplayText(value);
    if (!isPlaceholderDisplayValue(text)) return text;
  }
  return "";
}

const LOCATION_HINTS = ["location", "wherehappened", "where", "site", "area", "berth", "jetty", "place", "premise"];
const DESCRIPTION_HINTS = ["whathappened", "description", "details", "narrative", "summary", "incident", "remark"];
const SEVERITY_HINTS = ["severity", "outcome", "howbad", "consequence", "injury", "risklevel"];
const SOURCE_HINTS = ["source", "channel", "submittedvia", "reportedvia"];
const PHOTO_HINTS = ["photo", "image", "attachment", "evidence", "picture"];

/**
 * Severity is encoded by weight, not hue — a high-tone pill stays legible in
 * greyscale, which matters because these get printed and pinned up.
 */
export function severityTone(severity: string): SeverityTone {
  const text = severity.toLowerCase();
  if (!text.trim()) return "none";
  if (/(major|lti|lost time|fatal|amputat|catastroph)/.test(text)) return "high";
  if (/(serious|high potential|medical|hospital)/.test(text)) return "mid";
  if (/(minor|first aid|no one was hurt|near.?miss)/.test(text)) return "low";
  return "low";
}

function countPhotos(data: Record<string, unknown>): number {
  let count = 0;
  for (const [key, value] of Object.entries(data)) {
    const normalized = normalizeFieldKey(key);
    if (!PHOTO_HINTS.some((hint) => normalized.includes(hint))) continue;
    if (Array.isArray(value)) count += value.length;
    else if (typeof value === "string" && value.trim()) count += value.split(/[,;\n]/).filter((part) => part.trim()).length;
    else if (value) count += 1;
  }
  return count;
}

function pad(value: number, size: number): string {
  return String(value).padStart(size, "0");
}

/**
 * The reference shown to people and searched on.
 *
 * A form with reference numbering turned on has already issued its own ID at
 * submit time, and that is the one on the reporter's screen, in the approval
 * email and on the printed PDF — so it wins.
 *
 * A form without numbering gets the same `CODE-DDMMYY-NNNN` shape derived from
 * what it does have: its catalogue code, the Malaysian day it was filed on, and
 * its SharePoint item id. The day is read in Malaysia time, not the reader's, so
 * a record does not appear to change date when opened from another timezone.
 * The trailing number is an item id rather than a count of that day, so these
 * are not contiguous — but they are unique, and they read the same way as an
 * issued reference instead of forcing people to learn two formats.
 *
 * This is a label, not an identity: see `recordKey` for the value the portal
 * uses to tell two records apart.
 */
export function buildReference(code: string, submission: Submission): string {
  const issued = (submission.referenceNo ?? "").trim();
  if (issued) return issued;
  const filed = parseDate(submission.submittedAt) ?? parseDate(submission.modifiedAt);
  return `${code}-${filed ? malaysiaDateKey(filed) : "000000"}-${pad(Number(submission.id) || 0, 4)}`;
}

/**
 * The value that identifies a record inside the portal — drawer targets, React
 * keys, lookups.
 *
 * Deliberately *not* the reference. Two forms that both issue references and
 * share a prefix would produce the same `040826-0001` on the same day, and the
 * derived references collide too whenever two forms share a catalogue code.
 * Either way the drawer would open the wrong record. List title plus item id is
 * unique by construction, because that is what SharePoint guarantees.
 */
export function recordKey(record: { listTitle: string; itemId: string }): string {
  return `${record.listTitle}::${record.itemId}`;
}

/**
 * A choice on the submissions Status filter: any status word, "open" for still
 * moving, "settled" for Done (records that have stopped moving), or "all".
 */
export type StatusChoice = StatFilter | "settled";

/** The statuses the Done choice holds. */
const SETTLED_STATUSES: readonly PortalStatus[] = ["Approved", "Recorded", "Cancelled", "Rejected"];

/** Whether a record passes a Status choice. */
export function matchesStatusChoice(
  record: Pick<PortalRecord, "status" | "done" | "returned" | "hasWorkflow"> & { expired?: boolean },
  choice: StatusChoice,
): boolean {
  if (choice === "all") return true;
  if (choice === "open") return !(record.done || record.returned || !record.hasWorkflow || record.expired);
  if (choice === "settled") return SETTLED_STATUSES.includes(record.status);
  return record.status === choice;
}

/** The filed-date choices on the submissions filter bar. */
export type FiledRange = "any" | "today" | "7d" | "30d";

/**
 * Whether a record was filed inside a range. "Today" is the Malaysian calendar
 * day (UTC+8, like every other portal date); the others count back from `now`.
 * A record with no filing date only passes "any".
 */
export function filedWithin(record: Pick<PortalRecord, "filedAt">, range: FiledRange, now: Date = new Date()): boolean {
  if (range === "any") return true;
  if (!record.filedAt) return false;
  if (range === "today") {
    // Malaysia has no daylight saving, so midnight MYT is always a fixed +08:00 instant.
    const startOfToday = Date.parse(`${malaysiaDateStamp(now)}T00:00:00+08:00`);
    const startOfTomorrow = startOfToday + 86_400_000;
    const filed = record.filedAt.getTime();
    return filed >= startOfToday && filed < startOfTomorrow;
  }
  const days = range === "7d" ? 7 : 30;
  return now.getTime() - record.filedAt.getTime() <= days * 86_400_000;
}

/**
 * Whether a record was filed between two Malaysian calendar days, both
 * inclusive. Each bound is a `YYYY-MM-DD` day or blank for open-ended; a
 * reversed pair is read the right way round. A record with no filing date
 * passes only when both bounds are blank.
 */
export function filedBetween(record: Pick<PortalRecord, "filedAt">, from: string, to: string): boolean {
  const day = /^\d{4}-\d{2}-\d{2}$/;
  let start = day.test(from) ? Date.parse(`${from}T00:00:00+08:00`) : null;
  let end = day.test(to) ? Date.parse(`${to}T00:00:00+08:00`) + 86_400_000 : null;
  if (start === null && end === null) return true;
  if (start !== null && end !== null && start >= end) {
    [start, end] = [end - 86_400_000, start + 86_400_000];
  }
  if (!record.filedAt) return false;
  const filed = record.filedAt.getTime();
  return (start === null || filed >= start) && (end === null || filed < end);
}

/** Strips separators so punctuation in a pasted reference does not matter. */
function compact(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Free-text match for the records list.
 *
 * References get separator-insensitive matching on top of the plain substring
 * search, because people retype them from memory ("0408260001"), read them off
 * a printed PDF, or paste them out of an email subject — and all three should
 * find the same row.
 */
export function recordMatchesQuery(
  record: Pick<PortalRecord, "reference" | "subject" | "formName">,
  query: string,
): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  if (`${record.reference} ${record.subject} ${record.formName}`.toLowerCase().includes(needle)) return true;
  const compactNeedle = compact(needle);
  return compactNeedle.length > 0 && compact(record.reference).includes(compactNeedle);
}

function resolveStatus(submission: Submission, overdue: boolean, hasWorkflow: boolean): PortalStatus {
  const raw = (submission.formStatus ?? "").toLowerCase();
  if (/return/.test(raw)) return "Returned";
  if (/cancel|withdraw/.test(raw)) return "Cancelled";
  if (/reject/.test(raw)) return "Rejected";
  if (/complete|approved|closed/.test(raw)) return "Approved";
  // Nothing is approving a form that has no approval step. It is filed, and
  // that is the whole of its lifecycle.
  if (!hasWorkflow) return "Recorded";
  return overdue ? "Past SLA" : "In approval";
}

function layerSignedAt(submission: Submission, index: number): Date | null {
  const layer = submission.layers[index];
  return parseDate(layer && "signedAt" in layer ? layer.signedAt : null);
}

function layerIsSigned(submission: Submission, index: number): boolean {
  const status = submission.layers[index]?.status;
  return status === "approved" || status === "confirmed" || status === "skipped";
}

function layerNote(submission: Submission, index: number): string {
  const enhanced = submission.enhancedLayers?.[index];
  if (enhanced?.type === "evaluation") return enhanced.notes ?? "";
  const layer = submission.layers[index];
  return layer?.rejectionReason ?? "";
}

/**
 * The chain to render for one submission.
 *
 * Normally the form's configured layers. When a submission carries workflow
 * columns its form no longer configures — a legacy filing, or a chain removed
 * after the fact — the layers it was filed under are reconstructed, so its
 * history is not silently dropped. When there is neither, there is no chain,
 * and that is a real answer rather than a missing one.
 */
function resolveChainLayers(entry: CatalogueEntry, submission: Submission): LayerConfigItem[] {
  if (entry.layers.length > 0) return entry.layers;

  const inflight = submission.enhancedLayers ?? [];
  const count = Math.max(inflight.length, submission.layers.length, submission.totalLayers, 0);
  if (count <= 0) return [];

  return Array.from({ length: count }, (_, index): LayerConfigItem => {
    const step = inflight[index];
    const email = step?.email ?? submission.layers[index]?.email ?? "";
    const base = {
      layerNumber: step?.layerNumber ?? index + 1,
      authMode: "365" as const,
      assignee: email
        ? { type: "user" as const, value: email }
        : { type: "field-reference" as const, value: `L${index + 1}_Email` },
    };
    return step?.type === "evaluation"
      ? { ...base, type: "evaluation", surveyElements: [] }
      : { ...base, type: "approval", confirmationType: "signature", allowRejectionReason: true };
  });
}

/**
 * Project a SharePoint submission into the shape the role dashboards read.
 *
 * Age is measured on the **current layer only** — from the previous layer's
 * signature (or the submission time for layer 1) to now. Overdue is that age
 * against the layer's own SLA, so "overdue" is computable per form type
 * instead of one global constant.
 *
 * A form with no layers gets none of that. It is not on layer 1 of 1, it is not
 * in approval, and it cannot be past an SLA it was never given.
 */
export function toPortalRecord(
  submission: Submission,
  entry: CatalogueEntry,
  directory: PeopleDirectory = {},
  assignmentOverrides: Record<string, string> = {},
  now: Date = new Date(),
): PortalRecord {
  const data = submission.submissionData;
  const layers = resolveChainLayers(entry, submission);
  const workflow = entry.layers.length > 0 ? entry.workflow : describeWorkflow(layers);
  const hasWorkflow = workflow.hasWorkflow;
  const totalLayers = layers.length;
  const at = hasWorkflow
    ? Math.min(Math.max((submission.currentLayer ?? 1) - 1, 0), totalLayers - 1)
    : 0;

  const filedAt = parseDate(submission.submittedAt);
  const hoursSinceFiled = hoursBetween(filedAt, now);
  const layerStartedAt = at > 0 ? layerSignedAt(submission, at - 1) ?? filedAt : filedAt;
  const hoursOnLayer = hasWorkflow ? hoursBetween(layerStartedAt, now) : 0;

  const currentLayerConfig = layers[at];
  const slaDays = !hasWorkflow
    ? 0
    : Number(currentLayerConfig?.slaDays) > 0
      ? Number(currentLayerConfig?.slaDays)
      : entry.slaDays;
  // No number, no deadline. A form nobody gave an SLA is not overdue on day
  // four — it has no fourth day to be late by.
  const hasSla = hasWorkflow && slaDays > 0;

  const statusPreview = (submission.formStatus ?? "").toLowerCase();
  // A form with no approval step is finished the moment it is filed (the
  // Toolbox Form, for one). Left "not done", the board put it under In
  // approval and counted it as layer "1 of 0".
  const done = !hasWorkflow || /complete|approved|closed|cancel|withdraw|reject/.test(statusPreview);
  const returned = /return/.test(statusPreview);

  const hoursOverdue = hasSla ? hoursOnLayer - slaDays * 24 : 0;
  const expiresAt = hasWorkflow ? resolvePermitExpiry(entry.validityRule, data) : null;
  // Expiry only matters while something is still waiting to be signed.
  const expired = !done && !returned && expiresAt !== null && expiresAt.getTime() < now.getTime();
  const overdue = hasSla && !done && !returned && !expired && hoursOverdue > 0;
  const status = expired ? "Expired" : resolveStatus(submission, overdue, hasWorkflow);

  const chain: PortalChainStep[] = layers.map((layer, index) => {
    const override = assignmentOverrides[String(layer.layerNumber)] ?? "";
    // The stored L{n}_Email comes before the config: on a shared layer that is
    // where the claim lands, and the config names several people, not a holder.
    const email = normalizeEmail(
      override
      || submission.layers[index]?.email
      || routedAssigneeEmail(layer.assignee)
      || "",
    );
    const who = email ? displayName(email, directory) : layerRoleLabel(layer, index);
    const signed = layerIsSigned(submission, index) || index < at;
    const current = index === at && !done && !returned;
    const signedAt = layerSignedAt(submission, index);

    return {
      layerNumber: layer.layerNumber,
      roleLabel: layerRoleLabel(layer, index),
      who,
      email,
      type: layer.type,
      state: signed ? "signed" : current ? "current" : "pending",
      statusText: signed ? "Signed" : current ? expired ? "Expired before it was signed" : `Awaiting ${firstName(who)}` : "Not started",
      subText: signed
        ? signedAt
          ? formatDisplayDayMonthTime(signedAt)
          : "signed"
        : current
          ? `on this layer ${formatHours(hoursOnLayer)}`
          : "opens when the layer before is signed",
      note: layerNote(submission, index),
    } satisfies PortalChainStep;
  });

  const currentStep = hasWorkflow ? chain[at] : undefined;
  const severity = findField(data, SEVERITY_HINTS);
  const subject = findField(data, DESCRIPTION_HINTS) || submission.title;
  const settled = done || returned || expired;

  return {
    submission,
    listTitle: submission.listTitle,
    itemId: submission.id,
    reference: buildReference(entry.code, submission),
    code: entry.code,
    formName: entry.name,
    subject,
    location: findField(data, LOCATION_HINTS),
    source: findField(data, SOURCE_HINTS) || (submission.submittedByEmail ? "Staff app" : "Public link"),
    submitter: submission.submitterName || submission.createdByName || submission.submittedByEmail || "Anonymous",
    submitterEmail: normalizeEmail(submission.submittedByEmail || submission.createdByEmail || ""),
    severity,
    tone: severityTone(severity),
    photos: countPhotos(data),
    filedAt,
    filedLabel: filedAt ? formatAgo(hoursSinceFiled) : "—",
    hoursSinceFiled,
    hoursOnLayer,
    ageOnLayerLabel: hasWorkflow ? formatHours(hoursOnLayer) : "—",
    at,
    totalLayers,
    hasWorkflow,
    workflowKind: workflow.kind,
    chain,
    layers,
    currentRole: settled ? "" : currentStep?.roleLabel ?? "",
    currentAssignee: settled ? "" : currentStep?.who ?? "",
    currentAssigneeEmail: settled ? "" : currentStep?.email ?? "",
    slaDays,
    hasSla,
    overdue,
    hoursOverdue: Math.max(0, hoursOverdue),
    slaNote: !hasSla
      ? ""
      : overdue
        ? `${formatHours(hoursOverdue)} past a ${slaDays}-day SLA`
        : `within a ${slaDays}-day SLA`,
    // What a screen says about the wait when it is not specifically reporting
    // an SLA. Without an SLA the honest line is how long it has actually sat,
    // which is information; "no SLA" is not.
    waitNote: settled || !hasWorkflow
      ? ""
      : hasSla
        ? overdue
          ? `${formatHours(hoursOverdue)} past a ${slaDays}-day SLA`
          : `within a ${slaDays}-day SLA`
        : `on this layer ${formatHours(hoursOnLayer)}`,
    status,
    expiresAt,
    expired,
    layerLabel: hasWorkflow ? `Layer ${at + 1} of ${totalLayers}` : "No approval step",
    stage: expired
      ? "Expired"
      : done
      ? status === "Approved" ? "Complete" : status === "Recorded" ? "Recorded" : "Withdrawn"
      : returned
        ? "With the submitter"
        : hasWorkflow
          ? `Layer ${at + 1} of ${totalLayers}`
          : "Recorded",
    done,
    returned,
  } satisfies PortalRecord;
}

/** Everything waiting on this person right now, worst wait first. */
export function queueFor(records: PortalRecord[], userEmail: string): PortalRecord[] {
  const email = normalizeEmail(userEmail);
  if (!email) return [];
  return records
    .filter((record) => record.hasWorkflow && !record.done && !record.returned && record.currentAssigneeEmail === email)
    .sort((a, b) => b.hoursOnLayer - a.hoursOnLayer);
}

/**
 * What the layer waiting on someone asks for: a signature, or an assessment.
 *
 * Null where nothing is being asked — no chain, already settled, or sent back
 * to the submitter — so a caller can tell "not waiting" from "waiting to be
 * approved" rather than reading a settled record as an approval.
 */
export function currentLayerType(record: PortalRecord): "approval" | "evaluation" | null {
  if (!record.hasWorkflow || record.done || record.returned) return null;
  return record.chain[record.at]?.type ?? null;
}

/** The verb for the button that settles one row of a queue. */
export function layerActionLabel(record: PortalRecord): string {
  return currentLayerType(record) === "evaluation" ? "Evaluate" : "Review";
}

export interface QueueVoice {
  /** Panel title — "Awaiting your approval" / "Awaiting your evaluation". */
  title: string;
  /** What finishing one of them does. */
  caption: string;
}

/**
 * How to name the pile of work sitting on one person's layer.
 *
 * "Awaiting your signature" was wrong for half the deployment: an evaluation
 * layer is assessed and never signed, so an evaluator was told to sign
 * something that has no signature on it. The name is read off the layers
 * actually waiting — every one of them, not the account's role label, because
 * one person is routinely an approver on one form and an evaluator on another
 * and only the records know which is in front of them today.
 *
 * An empty queue has no layers to read, so it falls back to what the account is
 * named on; "your queue is clear" should still be clear of the right thing.
 */
export function queueVoice(queue: PortalRecord[], fallback: "approval" | "evaluation" = "approval"): QueueVoice {
  const kinds = new Set(queue.map(currentLayerType).filter((type): type is "approval" | "evaluation" => Boolean(type)));
  const kind = kinds.size === 0 ? fallback : kinds.size > 1 ? "mixed" : [...kinds][0];

  if (kind === "evaluation") {
    return {
      title: "Awaiting your evaluation",
      caption: "your assessment releases it to the layer after yours",
    };
  }
  if (kind === "mixed") {
    return {
      title: "Awaiting your approval or evaluation",
      caption: "each one moves to the layer after yours as you finish it",
    };
  }
  return {
    title: "Awaiting your approval",
    caption: "signing releases it to the next layer immediately",
  };
}

/** High-severity, filed in the last 24 hours, not closed. */
export function severeRecords(records: PortalRecord[]): PortalRecord[] {
  return records
    .filter((record) => (record.tone === "high" || record.tone === "mid") && record.hoursSinceFiled <= 24 && !record.done)
    .sort((a, b) => a.hoursSinceFiled - b.hoursSinceFiled);
}

/** Past SLA, oldest first. Age is measured on the current layer only. */
export function stuckRecords(records: PortalRecord[]): PortalRecord[] {
  return records.filter((record) => record.overdue).sort((a, b) => b.hoursOnLayer - a.hoursOnLayer);
}

/**
 * Whether anything in view has an SLA at all.
 *
 * Screens ask this before rendering an SLA column, filter, stat or panel: a
 * deployment where no form declares one should not carry the vocabulary of a
 * feature it does not use. It reads the catalogue rather than the records so
 * the answer does not flip as rows are filtered away.
 */
export function anySla(source: { hasSla: boolean }[]): boolean {
  return source.some((item) => item.hasSla);
}

/** The longest-waiting open items, worst first — with or without an SLA. */
export function waitingLongest(records: PortalRecord[], limit = 6): PortalRecord[] {
  return records
    .filter((record) => record.hasWorkflow && !record.done && !record.returned)
    .sort((a, b) => b.hoursOnLayer - a.hoursOnLayer)
    .slice(0, limit);
}

export interface BottleneckRow {
  name: string;
  role: string;
  open: number;
  breached: number;
  worstHours: number;
  worstLabel: string;
  /** Width proportional to the worst wait in the set. */
  barPercent: number;
}

/** Approvers ranked by the longest wait on their current layer. */
export function bottlenecks(records: PortalRecord[], limit = 4): BottleneckRow[] {
  const byPerson = new Map<string, Omit<BottleneckRow, "worstLabel" | "barPercent">>();

  for (const record of records) {
    if (record.done || record.returned || !record.currentAssignee) continue;
    const key = `${record.currentAssignee}||${record.currentRole}`;
    const row = byPerson.get(key) ?? {
      name: record.currentAssignee,
      role: record.currentRole,
      open: 0,
      breached: 0,
      worstHours: 0,
    };
    row.open += 1;
    if (record.overdue) row.breached += 1;
    row.worstHours = Math.max(row.worstHours, record.hoursOnLayer);
    byPerson.set(key, row);
  }

  const rows = [...byPerson.values()].sort((a, b) => b.worstHours - a.worstHours).slice(0, limit);
  const worstMax = Math.max(1, ...rows.map((row) => row.worstHours));

  return rows.map((row) => ({
    ...row,
    worstLabel: formatHours(row.worstHours),
    barPercent: Math.round((row.worstHours / worstMax) * 100),
  }));
}
