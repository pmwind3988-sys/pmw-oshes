/**
 * submitterCc.ts — the server's own answer to "who is CC'd on this layer email?".
 *
 * A layer-2 email can leave from three places: the server's sign-off route
 * (`api/evaluate.ts`), the browser's signed-in sign-off (through
 * `api/send-email.ts`), and the scheduled-email cron. Each asks here, so the
 * submitter is copied the same way whichever route sent it. The answer is read
 * from the form's `Master Form` row and the response row on the server, never
 * taken from the request.
 *
 * A failed lookup sends the email without the CC rather than not at all: the
 * approver must still get their task.
 */
import { queryMasterFormByTitle } from "./graphClient.js";
import { logWarn } from "./logger.js";
import { CC_SUBMITTER_COLUMN, CC_SUBMITTER_LAYER, ccForLayerEmail, parseCcSubmitter } from "./ccSubmitter.js";

export async function resolveSubmitterCc(
  token: string,
  params: { formTitle: string; layer: number; submittedBy: unknown; recipients: string[] },
): Promise<string[]> {
  if (params.layer !== CC_SUBMITTER_LAYER || !params.formTitle.trim()) return [];
  try {
    const form = await queryMasterFormByTitle(token, params.formTitle);
    return ccForLayerEmail({
      enabled: parseCcSubmitter(form?.fields?.[CC_SUBMITTER_COLUMN]),
      layer: params.layer,
      submittedBy: params.submittedBy,
      recipients: params.recipients,
    });
  } catch (error) {
    logWarn("cc-submitter", "Could not read the CC switch; sending without the submitter copied", {
      formTitle: params.formTitle,
      errorMessage: error instanceof Error ? error.message : String(error),
    });
    return [];
  }
}
