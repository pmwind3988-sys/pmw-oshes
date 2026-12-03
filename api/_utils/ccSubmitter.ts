/**
 * ccSubmitter.ts — copy the person who submitted a form on its layer-2 email.
 *
 * When layer 1 signs off and the form moves to layer 2, the layer-2 email goes
 * to layer 2's approvers as usual. With this switched on for a form, the
 * person who first submitted it is CC'd on that one email, so they can see
 * their form has moved on. Layer 1 and layer 3+ emails are never copied.
 *
 * The switch lives on the form's own `Master Form` row, in the
 * `CcSubmitterLayer2` column. It is set from Manage in this app, not from the
 * form builder, so republishing the form does not wipe it.
 *
 * Browser-safe: the Manage screen imports the column name too.
 */

export const CC_SUBMITTER_COLUMN = "CcSubmitterLayer2";

/** The only layer whose email copies the submitter. */
export const CC_SUBMITTER_LAYER = 2;

/** Reads the stored switch. Anything other than an explicit yes is off. */
export function parseCcSubmitter(raw: unknown): boolean {
  if (raw === true) return true;
  const text = String(raw ?? "").trim().toLowerCase();
  return text === "true" || text === "yes" || text === "1";
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Who to CC on the email for `layer`: the submitter, when the switch is on, the
 * layer is 2, the submitter signed in (so we have a real address — a guest is
 * saved as "GUEST"), and they are not already one of the layer's recipients.
 */
export function ccForLayerEmail(params: {
  enabled: boolean;
  layer: number;
  submittedBy: unknown;
  recipients: string[];
}): string[] {
  if (!params.enabled || params.layer !== CC_SUBMITTER_LAYER) return [];
  const submitter = String(params.submittedBy ?? "").trim();
  if (!EMAIL_PATTERN.test(submitter)) return [];
  const lower = submitter.toLowerCase();
  if (params.recipients.some((recipient) => recipient.trim().toLowerCase() === lower)) return [];
  return [submitter];
}
