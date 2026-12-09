import { setCorsHeaders, validateApiKey } from "./_utils/auth.js";
import {
  getGraphToken,
  queryListItems,
  updateListItemFields,
} from "./_utils/graphClient.js";
import { logError, logWarn } from "./_utils/logger.js";
import { OSHES_LISTS } from "./_utils/oshesConfig.js";
import {
  buildWorkflowActionEmail,
  deliverWorkflowEmail,
  getDueWorkflowEmailSchedules,
  parseWorkflowEmailSchedule,
  setWorkflowEmailSchedule,
} from "./_utils/workflowEmail.js";
import { REFERENCE_NO_FIELD } from "./_utils/referenceNumber.js";
import { parseValidEmailList } from "./_utils/layerRecipients.js";
import { testRunDispatchFor } from "./_utils/testRun.js";
import { resolveSubmitterCc } from "./_utils/submitterCc.js";

function scheduledRecipients(recipient: string): string | string[] {
  const parsed = parseValidEmailList(recipient);
  if (parsed.length === 0) return recipient;
  return parsed.length === 1 ? parsed[0] : parsed;
}

interface ApiRequest {
  method: string;
  headers: Record<string, string | string[] | undefined>;
}

interface ApiResponse {
  status(code: number): ApiResponse;
  json(data: Record<string, unknown>): void;
  setHeader(name: string, value: string): void;
  end(): void;
}

function isAuthorized(req: ApiRequest): boolean {
  const cronSecret = process.env.CRON_SECRET;
  const authorization = req.headers.authorization;
  const authValue = Array.isArray(authorization) ? authorization[0] : authorization;
  if (cronSecret && authValue === `Bearer ${cronSecret}`) return true;
  return validateApiKey(req.headers).valid;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  setCorsHeaders(res);
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!isAuthorized(req)) return res.status(401).json({ error: "Unauthorized" });

  try {
    const token = await getGraphToken();
    const forms = await queryListItems(token, OSHES_LISTS.masterForm, { top: 500 });
    let sent = 0;
    let failed = 0;
    let examined = 0;

    for (const form of forms) {
      const formTitle = typeof form.fields.Title === "string" ? form.fields.Title.trim() : "";
      if (!formTitle) continue;
      let items;
      try {
        items = await queryListItems(token, formTitle, { top: 500 });
      } catch {
        continue;
      }

      for (const item of items) {
        const dueEntries = getDueWorkflowEmailSchedules(item.fields.WorkflowEmailSchedule);
        for (const entry of dueEntries) {
          examined++;
          const currentLayer = Number(item.fields.CurrentLayer || item.fields.CurrentApprovalLayer || 0);
          if (currentLayer && currentLayer !== entry.layer) continue;

          // Scheduled mail can fall due weeks after the ticket that started a
          // test run expired, so the redirect comes off the stored row. A test
          // row whose address is gone or corrupt is refused rather than falling
          // back to `entry.recipient`, which would mail a real approver from a
          // rehearsal. Marked "failed" rather than left "scheduled" so it is not
          // picked up again on every run.
          const dispatch = testRunDispatchFor(item.fields);
          if (dispatch.kind === "blocked") {
            failed++;
            logWarn("api:workflow-email-cron", "Test run has no usable redirect address; refusing to deliver rather than mailing a real approver", {
              formTitle,
              itemId: item.id,
              layer: entry.layer,
            });
            const refused = setWorkflowEmailSchedule(
              parseWorkflowEmailSchedule(item.fields.WorkflowEmailSchedule),
              { ...entry, status: "failed", updatedAt: new Date().toISOString() },
            );
            await updateListItemFields(token, formTitle, item.id, {
              WorkflowEmailSchedule: JSON.stringify(refused),
            });
            continue;
          }

          const schedule = setWorkflowEmailSchedule(
            parseWorkflowEmailSchedule(item.fields.WorkflowEmailSchedule),
            { ...entry, status: "sending", updatedAt: new Date().toISOString() },
          );
          await updateListItemFields(token, formTitle, item.id, {
            WorkflowEmailSchedule: JSON.stringify(schedule),
          });

          try {
            // Entries saved by the browser's sign-off carry no CC, so a layer-2
            // entry without one asks the form's switch at send time.
            const cc = entry.cc?.length
              ? entry.cc
              : await resolveSubmitterCc(token, {
                formTitle,
                layer: entry.layer,
                submittedBy: item.fields.SubmittedBy,
                recipients: ([] as string[]).concat(scheduledRecipients(entry.recipient)),
              });
            await deliverWorkflowEmail(
              token,
              withCc(buildWorkflowActionEmail({
                formTitle,
                submittedBy: entry.submittedBy,
                responseItemId: item.id,
                layer: entry.layer,
                totalLayers: entry.totalLayers,
                // A fan-out layer stores its whole delivery list in one string;
                // split it back out so Graph gets separate recipients.
                recipient: scheduledRecipients(entry.recipient),
                layerType: entry.layerType,
                reviewLink: entry.reviewLink,
                authMode: entry.authMode,
                referenceNo: String(item.fields[REFERENCE_NO_FIELD] || ""),
                submittedAt: entry.submittedAt,
              }), cc),
              {
                listTitle: formTitle,
                responseItemId: item.id,
                layer: entry.layer,
                testRun: dispatch.kind === "redirect" ? dispatch.redirect : undefined,
              },
            );
            sent++;
          } catch (error) {
            failed++;
            logWarn("api:workflow-email-cron", "Scheduled workflow email failed", {
              formTitle,
              itemId: item.id,
              layer: entry.layer,
              errorMessage: error instanceof Error ? error.message : String(error),
            });
          }
        }
      }
    }

    return res.status(200).json({ ok: true, examined, sent, failed });
  } catch (error) {
    logError("api:workflow-email-cron", "Scheduled workflow email run failed", error);
    return res.status(500).json({ error: "Internal server error. Please try again." });
  }
}

/** Puts back the CC a scheduled entry was saved with. */
function withCc<T extends { cc?: string[] }>(message: T, cc: string[] | undefined): T {
  return cc?.length ? { ...message, cc } : message;
}
