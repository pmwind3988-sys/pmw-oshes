import type { LayerAssignee, LayerConfigItem } from "../types";
import { resolveLayerRecipients } from "./layerRecipients";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Assignee types whose `value` is a question name, never an address. */
const DATA_RESOLVED_TYPES = new Set(["field-reference", "department-approver"]);

/**
 * A layer can name its reviewer directly, either as one mailbox (`user`) or as
 * several in a single semicolon-separated string (`users`). The other declared
 * types — `field-reference`, `department-approver` — resolve from submitted data.
 *
 * Treating `users` as a field reference is what made a form with a multi-name
 * layer unsubmittable: the resolver looked for an answer keyed by the literal
 * "a@x.com; b@x.com", found nothing, and threw before anything was written.
 *
 * Config is authored outside this app, so an assignee type we do not recognise
 * is also read as a roster when its value spells out addresses — a question name
 * never contains "@", so this cannot swallow a genuine data-resolved assignee.
 * Without it, the next variant spelling ("approvers", "group", …) would fail the
 * same way `users` did.
 */
export function isFixedAssignee(assignee: LayerAssignee): boolean {
  const { type, value } = assignee as { type: string; value: string };
  if (type === "user" || type === "users") return true;
  if (DATA_RESOLVED_TYPES.has(type)) return false;
  return parseAssigneeEmails(value ?? "").some((entry) => EMAIL_RE.test(entry));
}

/**
 * Splits a fixed assignee value into addresses. People pickers hand back ";",
 * hand-edited config tends to use "," — accept both, plus newlines.
 */
export function parseAssigneeEmails(value: string): string[] {
  return value
    .split(/[;,\n]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/** Every mailbox a layer names outright; empty for data-resolved assignees. */
export function fixedAssigneeEmails(assignee: LayerAssignee): string[] {
  return isFixedAssignee(assignee) ? parseAssigneeEmails(assignee.value) : [];
}

/** Named mailboxes that are actually addressable — typos never match a signed-in user. */
export function validFixedAssigneeEmails(assignee: LayerAssignee): string[] {
  return fixedAssigneeEmails(assignee).filter((email) => EMAIL_RE.test(email));
}

/**
 * A layer naming two or more mailboxes is *shared*: it belongs to none of them
 * individually. Nobody holds it until one of them acts on it.
 */
export function isSharedAssigneeLayer(assignee: LayerAssignee): boolean {
  return validFixedAssigneeEmails(assignee).length > 1;
}

/**
 * The address written to `L{n}_Email` when the submission is created.
 *
 * A shared layer routes to nobody, so this is deliberately empty — the column
 * stays blank until whoever picks the layer up completes it, at which point it
 * records who actually signed. Access while it is blank comes from
 * `canActOnLayer`, not from this value.
 */
export function routedAssigneeEmail(assignee: LayerAssignee): string {
  if (isSharedAssigneeLayer(assignee)) return "";
  return fixedAssigneeEmails(assignee)[0] ?? "";
}

/** Back-compat alias: the first named mailbox, shared or not. */
export function primaryFixedAssigneeEmail(assignee: LayerAssignee): string {
  return fixedAssigneeEmails(assignee)[0] ?? "";
}

function normalize(value: unknown): string {
  if (!value) return "";
  const trimmed = String(value).trim().toLowerCase();
  const loginName = trimmed.includes("|") ? trimmed.split("|").pop() ?? trimmed : trimmed;
  return loginName.replace(/^mailto:/, "");
}

/**
 * Who may act on layer `n`, as saved on the submission — the same rule the
 * pmw-hrform builder uses (`isLayerActor`): the full `L{n}_Emails` list when it
 * has one, else `L{n}_Email`. The builder stores only the first person in
 * `L{n}_Email`, so reading that column alone locks everyone else out.
 */
export function layerActorsValue(fields: Record<string, unknown> | null | undefined, n: number): string {
  if (!fields) return "";
  const list = String(fields[`L${n}_Emails`] ?? "").trim();
  const holder = String(fields[`L${n}_Email`] ?? "").trim();
  if (!list) return holder;
  // A reassignment from this app moves only L{n}_Email. A holder who is not on
  // the saved list was put there afterwards, and they alone hold the layer.
  if (holder && !storedLayerEmails(list).some((email) => normalize(email) === normalize(holder))) return holder;
  return list;
}

/**
 * The addresses held in `L{n}_Email`. Usually one, but a layer whose reviewers
 * come from a form answer naming several people stores them all in one string
 * ("a@x.com; b@x.com"), and each of them holds the layer.
 */
function storedLayerEmails(storedLayerEmail: unknown): string[] {
  return parseAssigneeEmails(String(storedLayerEmail ?? "")).filter((email) => EMAIL_RE.test(email));
}

/**
 * Who to tell that a layer is waiting. `L{n}_Email` names the holder once there
 * is one; a shared layer has none until somebody claims it, so everyone named on
 * it is told instead.
 *
 * The layer's "Notify also" mailboxes are added on top — or, when the layer is
 * set to "Send only to these mailboxes", replace the people entirely: the notice
 * lands in the shared mailbox and whichever assignee picks it up acts from
 * there. Access is unchanged, so a mailbox can never act on a layer itself.
 *
 * A layer with nobody able to act stays empty, so callers still refuse to route
 * a notice nobody could complete.
 */
export function layerRecipients(
  layer: LayerConfigItem | undefined,
  storedLayerEmail: unknown,
): string[] {
  const stored = storedLayerEmails(storedLayerEmail);
  const actors = stored.length > 0
    ? stored
    : layer ? validFixedAssigneeEmails(layer.assignee) : [];
  if (actors.length === 0) return [];
  return resolveLayerRecipients(actors, layer);
}

/**
 * The address to stamp into `L{n}_Email` when someone completes a layer.
 *
 * Only a shared layer that nobody has claimed yet gets stamped — that is the
 * moment "one of these people" becomes "this person", and it is what the record,
 * the PDF and any later reassignment read afterwards. Returns undefined when
 * there is nothing to claim, so callers can leave the column untouched.
 */
export function claimLayerEmail(
  layer: LayerConfigItem | undefined,
  storedLayerEmail: unknown,
  actorEmail: unknown,
): string | undefined {
  if (!layer) return undefined;
  // Several people stored from a form answer: whoever acts becomes the holder.
  if (storedLayerEmails(storedLayerEmail).length < 2) {
    if (!isSharedAssigneeLayer(layer.assignee)) return undefined;
    if (normalize(storedLayerEmail)) return undefined;
  }
  const actor = String(actorEmail ?? "").trim();
  return actor || undefined;
}

/**
 * Whether `signedInEmail` may act on a layer.
 *
 * `L{n}_Email` stays authoritative whenever it holds an address — that covers a
 * single named assignee, a per-submission reassignment, and a shared layer that
 * has already been claimed. Only while it is blank does a shared layer fall back
 * to its roster, so any one of the named people can pick the layer up.
 */
export function canActOnLayer(
  layer: LayerConfigItem | undefined,
  storedLayerEmail: unknown,
  signedInEmail: unknown,
): boolean {
  const signedIn = normalize(signedInEmail);
  if (!signedIn) return false;

  const stored = storedLayerEmails(storedLayerEmail).map(normalize);
  if (stored.length > 0) return stored.includes(signedIn);
  // Something stored that is not a plain address (e.g. a claims login) — compare as is.
  const raw = normalize(storedLayerEmail);
  if (raw) return raw === signedIn;

  if (!layer) return false;
  return validFixedAssigneeEmails(layer.assignee).some((email) => normalize(email) === signedIn);
}
