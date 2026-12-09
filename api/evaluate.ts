import { validateApiKey, setCorsHeaders } from "./_utils/auth.js";
import { getGraphToken, getSharePointToken, queryListItems, queryListItemById, queryMasterFormByTitle, queryWebFormVersion, resolveResponseListName, updateListItemFields } from "./_utils/graphClient.js";
import { logError, logWarn } from "./_utils/logger.js";
import { OSHES_LISTS } from "./_utils/oshesConfig.js";
import {
  buildWorkflowActionEmail,
  getApplicationBaseUrl,
  scheduleOrDeliverWorkflowEmail,
  type WorkflowEmailScheduleConfig,
} from "./_utils/workflowEmail.js";
import { REFERENCE_NO_FIELD } from "./_utils/referenceNumber.js";
import { denyLayerItemAccess } from "./_utils/layerItemAccess.js";
import { parseValidityRule, VALIDITY_RULE_COLUMN } from "./_utils/permitValidity.js";
import { ccForLayerEmail, CC_SUBMITTER_COLUMN, parseCcSubmitter } from "./_utils/ccSubmitter.js";
import { findReviewFile, REVIEW_FILE_MAX_BYTES, reviewFileContentType, reviewFileName } from "./_utils/reviewFiles.js";
import { linkTokenField, mintLinkToken, readLinkToken } from "./_utils/linkToken.js";
import { reissueReviewLink } from "./_utils/linkReissue.js";
import { resolveLayerRecipients, type LayerNotifyConfig } from "./_utils/layerRecipients.js";
import { createApprovalDirectoryReader } from "./_utils/approvalDirectory.js";
import { testRunDispatchFor } from "./_utils/testRun.js";
import { recordTestRunSteps, type TestRunStepDeps } from "./_utils/testRunActions.js";
import type { TestRunStep } from "./_utils/testRunTrail.js";

/**
 * What a link issued before bindings existed is told. Deliberately the same
 * answer whether the submission exists, sits at another layer, or was never
 * the clicker's to see — a reply that varied would restore the id-counting
 * this replaced.
 */
const LINK_REPLACED_MESSAGE =
  "This review link has been replaced. A fresh link has been sent to the address this review was assigned to — please use the newest email.";

/** What a link that does not belong to the submission it named is told. */
const LINK_MISMATCH_MESSAGE = "This review link does not open this submission.";

const LINK_EXPIRED_MESSAGE = "This review link has expired, or the permit is past its validity.";

/** Query values arrive as string | string[] depending on the runtime. */
function firstQueryValue(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return typeof value[0] === "string" ? value[0].trim() : "";
  return typeof value === "string" ? value.trim() : "";
}

const SP_SITE_URL = (process.env.VITE_SP_SITE_URL || process.env.SP_SITE_URL || "").replace(/\/$/, "");

interface ApiRequest {
  body: Record<string, unknown>;
  query: Record<string, string | string[]>;
  method: string;
  headers: Record<string, string | string[] | undefined>;
}

interface ApiResponse {
  status(code: number): ApiResponse;
  json(data: Record<string, unknown>): void;
  send(body: Buffer): void;
  setHeader(name: string, value: string): void;
  end(): void;
}

function rejectedAtLayerStatus(layerNumber: number): string {
  return `Rejected at Layer ${layerNumber}`;
}

const SYSTEM_FIELDS = new Set([
  "id", "Id", "Title", "SubmittedBy", "SubmittedAt", "Status", "CurrentApprovalLayer",
  "FormVersion", "FormID", "RawJSON", "CurrentLayer", "FormStatus", "EvaluationData", "WorkflowAssignmentData", "WorkflowEmailLog", "WorkflowEmailSchedule",
  "PDPAConsent", "PDPANoticeVersion", "PDPAConsentAt", "RetentionUntil",
  "Author", "Editor", "Created", "Modified", "ContentType", "PermMask",
  "SelectedBranch", REFERENCE_NO_FIELD,
]);

function isWorkflowField(key: string): boolean {
  return SYSTEM_FIELDS.has(key) || /^L\d+_/.test(key);
}

const RECIPIENT_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Who to tell that a layer is waiting. `L{n}_Email` names the holder once there
 * is one; a shared layer ("users" assignee) has none until somebody claims it,
 * so everyone the config names is told instead. The layer's "Notify also"
 * mailboxes are added, or replace the people on a "Send only" layer.
 * Mirrors src/utils/layerAssignees.ts — api/ does not import from src/.
 */
function nextLayerRecipients(layer: Record<string, unknown> | undefined, storedEmail: string): string[] {
  const actors = nextLayerActors(layer, storedEmail);
  if (actors.length === 0) return [];
  return resolveLayerRecipients(actors, layer as LayerNotifyConfig | undefined);
}

function nextLayerActors(layer: Record<string, unknown> | undefined, storedEmail: string): string[] {
  const stored = storedEmail.trim();
  if (RECIPIENT_EMAIL_RE.test(stored)) return [stored];

  const assignee = layer?.assignee;
  if (!assignee || typeof assignee !== "object") return [];
  const { type, value } = assignee as { type?: unknown; value?: unknown };
  if (typeof value !== "string") return [];
  // field-reference / department-approver values are question names, not people.
  if (type === "field-reference" || type === "department-approver") return [];
  return value.split(/[;,\n]/).map((entry) => entry.trim()).filter((entry) => RECIPIENT_EMAIL_RE.test(entry));
}

// isTerminalLayerStatus / isTerminalFormStatus moved to _utils/layerItemAccess.ts,
// alongside the rest of the rules deciding whether a link may open a submission.

function parseSurveyJson(raw: unknown): unknown {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return parsed.surveyJson || parsed;
  } catch {
    return null;
  }
}

function parseVersionPayload(raw: unknown): { surveyJson: unknown; meta: Record<string, unknown> } {
  if (typeof raw !== "string" || !raw.trim()) return { surveyJson: null, meta: {} };
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      surveyJson: parsed.surveyJson || parsed,
      meta: isRecord(parsed.meta) ? parsed.meta : {},
    };
  } catch {
    return { surveyJson: null, meta: {} };
  }
}

/**
 * Who may act on a layer, as recorded on the submission: `L{n}_Emails` when
 * the layer names several people, else the single `L{n}_Email`.
 */
function layerActorEmails(fields: Record<string, unknown>, layerNumber: number): string[] {
  const raw = String(fields[`L${layerNumber}_Emails`] || fields[`L${layerNumber}_Email`] || "");
  const seen = new Set<string>();
  const result: string[] = [];
  for (const entry of raw.split(/[;,\n]/)) {
    const email = entry.trim();
    const key = email.toLowerCase();
    if (!RECIPIENT_EMAIL_RE.test(email) || seen.has(key)) continue;
    seen.add(key);
    result.push(email);
  }
  return result;
}

/**
 * The signer's name and post, from their `Approval Directory` row.
 *
 * The directory is what routing already trusts about a person, so the position
 * printed under a signature is the same one that decided the request reached
 * them. Absent — no row, an inactive row, no directory at all — both are left
 * out, and the page prints the name the address spells out and the layer title
 * in their place.
 */
async function readSignerIdentity(graphToken: string, email: string): Promise<{ name: string; position: string }> {
  const row = email
    ? await createApprovalDirectoryReader(graphToken).lookupPerson(email).catch(() => null)
    : null;
  return {
    name: row?.name?.trim() || "",
    position: row?.position?.trim() || "",
  };
}

/** The `L{n}_ActedByName` / `L{n}_ActedByPosition` patch for one signer. */
async function signerStampFor(graphToken: string, layerNumber: number, email: string): Promise<Record<string, string>> {
  const signer = await readSignerIdentity(graphToken, email);
  const stamp: Record<string, string> = {};
  if (signer.name) stamp[`L${layerNumber}_ActedByName`] = signer.name.slice(0, 255);
  if (signer.position) stamp[`L${layerNumber}_ActedByPosition`] = signer.position.slice(0, 255);
  return stamp;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function collectMediaFieldNames(surveyJson: unknown): Set<string> {
  const names = new Set<string>();
  const root = isRecord(surveyJson) && isRecord(surveyJson.surveyJson) ? surveyJson.surveyJson : surveyJson;
  const walk = (elements: unknown): void => {
    if (!Array.isArray(elements)) return;
    for (const element of elements) {
      if (!isRecord(element)) continue;
      const type = typeof element.type === "string" ? element.type : "";
      const name = typeof element.name === "string" ? element.name : "";
      if (name && ["signaturepad", "imageupload", "file"].includes(type)) {
        names.add(name);
        // A question named like a SharePoint column (`attachments`) is stored
        // under `<name>_Answer`; see RESERVED_COLUMN_NAMES in submit-form.ts.
        names.add(`${name}_Answer`);
      }
      walk(element.elements);
      walk(element.templateElements);
    }
  };
  if (isRecord(root) && Array.isArray(root.pages)) {
    for (const page of root.pages) {
      if (isRecord(page)) walk(page.elements);
    }
  }
  return names;
}

function normalizeMaybeJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed || !/^[{[]/.test(trimmed)) return value;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return value;
  }
}

function toAbsoluteSharePointUrl(value: string): string {
  if (!value || value.startsWith("http") || value.startsWith("data:")) return value;
  if (!value.startsWith("/")) return value;
  try {
    return `${new URL(SP_SITE_URL).origin}${value}`;
  } catch {
    return value;
  }
}

function extractImageSrcFromHtml(value: string): string {
  return value.match(/<img\b[^>]*\bsrc=(["'])(.*?)\1/i)?.[2]?.trim() ?? "";
}

function splitSharePointUrlFieldValue(value: string): string {
  const separatorIndex = value.search(/,\s+/);
  return separatorIndex === -1 ? value : value.slice(0, separatorIndex).trim();
}

function linkFromRecord(record: Record<string, unknown>): string {
  for (const key of ["Url", "url", "webUrl", "WebUrl", "LinkingUrl", "linkingUrl", "ServerRelativeUrl", "serverRelativeUrl"]) {
    const next = record[key];
    if (typeof next === "string" && next.trim()) return toAbsoluteSharePointUrl(next.trim());
  }
  const serverUrl = record.serverUrl || record.ServerUrl;
  const relativeUrl = record.serverRelativeUrl || record.ServerRelativeUrl;
  if (typeof serverUrl === "string" && typeof relativeUrl === "string") {
    return `${serverUrl.replace(/\/$/, "")}${relativeUrl}`;
  }
  return "";
}

function mediaSourcesFromValue(value: unknown): string[] {
  const normalized = normalizeMaybeJson(value);
  if (Array.isArray(normalized)) return normalized.flatMap(mediaSourcesFromValue);
  if (isRecord(normalized)) {
    const link = linkFromRecord(normalized);
    return link ? [link] : [];
  }
  if (typeof normalized !== "string") return [];
  const trimmed = normalized.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("data:image/")) return [trimmed];
  const htmlSrc = extractImageSrcFromHtml(trimmed);
  const candidate = splitSharePointUrlFieldValue(htmlSrc || trimmed);
  if (/^(https?:\/\/|\/)/i.test(candidate)) return [toAbsoluteSharePointUrl(candidate)];
  return [];
}

function encodeServerRelativePathParam(serverRelativeUrl: string): string {
  return encodeURIComponent(serverRelativeUrl.replace(/'/g, "''")).replace(/%2F/gi, "/");
}

function serverRelativePath(value: string): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith("data:")) return "";
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      const siteUrl = new URL(SP_SITE_URL);
      const mediaUrl = new URL(trimmed);
      if (siteUrl.origin.toLowerCase() !== mediaUrl.origin.toLowerCase()) return "";
      return decodeURIComponent(mediaUrl.pathname);
    }
  } catch {
    return "";
  }
  return trimmed.startsWith("/") ? decodeURIComponent(trimmed.split(/[?#]/)[0] ?? trimmed) : "";
}

function sharePointFileValueUrl(value: string): string {
  const serverPath = serverRelativePath(value);
  if (!serverPath) return "";
  return `${SP_SITE_URL}/_api/web/getFileByServerRelativePath(decodedurl='${encodeServerRelativePathParam(serverPath)}')/$value`;
}

async function fetchAsDataUrl(token: string, requestUrl: string): Promise<string> {
  const response = await fetch(requestUrl, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "image/*,*/*",
    },
  });
  if (!response.ok) throw new Error(`Media fetch failed: ${response.status}`);
  const contentType = response.headers.get("content-type") || "application/octet-stream";
  if (!contentType.startsWith("image/")) throw new Error(`Media is not an image: ${contentType}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  return `data:${contentType};base64,${buffer.toString("base64")}`;
}

/**
 * Inline a stored image so a public reviewer — who holds no SharePoint token —
 * can actually see it. The `$value` endpoint is tried first because it is the
 * one that serves raw bytes, then the URL as stored, since library layouts vary
 * and a failure here shows the reviewer a broken image.
 */
async function sourceToDataUrl(token: string, source: string): Promise<string> {
  if (source.startsWith("data:image/")) return source;
  const candidates = [sharePointFileValueUrl(source), source].filter(Boolean);
  let lastError: unknown = null;
  for (const candidate of candidates) {
    try {
      return await fetchAsDataUrl(token, candidate);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Media fetch failed");
}

function isImageLikeSource(source: string): boolean {
  return /^data:image\//i.test(source) || /\.(png|jpe?g|gif|webp|bmp|svg)([?#].*)?$/i.test(source);
}

/**
 * Which fields to inline. The declared media questions always count, but a form
 * may hold an image in a plain column too — a signature written to a URL field,
 * an older form whose question type was never one of the media types — so any
 * value that resolves to an image source is inlined as well.
 */
function collectInlinableFields(surveyJson: unknown, fields: Record<string, unknown>): Map<string, string[]> {
  const declared = collectMediaFieldNames(surveyJson);
  const inlinable = new Map<string, string[]>();

  for (const [fieldName, value] of Object.entries(fields)) {
    if (isWorkflowField(fieldName)) continue;
    const sources = mediaSourcesFromValue(value);
    if (sources.length === 0) continue;
    if (!declared.has(fieldName) && !sources.some(isImageLikeSource)) continue;
    inlinable.set(fieldName, sources);
  }

  return inlinable;
}

async function buildMediaSrcByField(surveyJson: unknown, fields: Record<string, unknown>): Promise<Record<string, string | string[]>> {
  const inlinable = collectInlinableFields(surveyJson, fields);
  if (inlinable.size === 0) return {};
  let spToken = "";
  const result: Record<string, string | string[]> = {};

  for (const [fieldName, sources] of inlinable) {
    const converted: string[] = [];
    for (const source of sources) {
      try {
        if (!spToken) spToken = await getSharePointToken();
        converted.push(await sourceToDataUrl(spToken, source));
      } catch (err) {
        // Best-effort: the reviewer still gets a link, but this is the only
        // place that knows why the image did not inline.
        logWarn("api:evaluate:get", "Could not inline media for public review", {
          fieldName,
          errorMessage: err instanceof Error ? err.message : String(err),
        });
        converted.push(source);
      }
    }
    result[fieldName] = converted.length === 1 ? converted[0] : converted;
  }

  return result;
}

/**
 * One attached file, for a public reviewer to preview in the page.
 *
 * Reached only after the link has been checked against the record, and only
 * for a file the link is already shown (see _utils/reviewFiles.ts). Served as a
 * download with a type picked from its name, so a file can never be opened as
 * a page on this site.
 */
async function sendReviewFile(
  res: ApiResponse,
  requested: string,
  visibleFields: Record<string, unknown>,
  context: { layerNumber: number; responseItemId: number },
) {
  const candidates = Object.values(visibleFields).flatMap(mediaSourcesFromValue);
  const serverPath = findReviewFile(requested, candidates, serverRelativePath);
  if (!serverPath) {
    logWarn("api:evaluate:get", "Refused a file that is not part of this review", context);
    return res.status(404).json({ error: "This file is not part of this review." });
  }

  const spToken = await getSharePointToken();
  const upstream = await fetch(sharePointFileValueUrl(serverPath), {
    headers: { Authorization: `Bearer ${spToken}`, Accept: "*/*" },
  });
  if (!upstream.ok) {
    logWarn("api:evaluate:get", "Could not load a review file", { ...context, status: upstream.status });
    return res.status(502).json({ error: "This file could not be loaded. Please try again later." });
  }

  const tooLarge = { error: "This file is too large to preview here.", tooLarge: true };
  if (Number(upstream.headers.get("content-length") || 0) > REVIEW_FILE_MAX_BYTES) return res.status(413).json(tooLarge);
  const body = Buffer.from(await upstream.arrayBuffer());
  if (body.length > REVIEW_FILE_MAX_BYTES) return res.status(413).json(tooLarge);

  const fileName = reviewFileName(serverPath);
  res.setHeader("Content-Type", reviewFileContentType(fileName));
  res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-store");
  return res.status(200).send(body);
}

async function handleGet(req: ApiRequest, res: ApiResponse) {
  const { token } = req.query as { token?: string };
  if (!token || typeof token !== "string") {
    return res.status(400).json({ error: "Missing token query parameter" });
  }

  try {
    const graphToken = await getGraphToken();

    // Find the token in all Master Form items
    const masterItems = await queryListItems(graphToken, OSHES_LISTS.masterForm, { top: 500 });
    let foundToken: Record<string, unknown> | null = null;
    let foundFormTitle = "";
    let foundValidityRule: unknown = undefined;
    let foundLayerNumber = 0;
    let layerConfig: { layers: Record<string, unknown>[]; manualBranches?: { name?: string; label?: string; layers?: Record<string, unknown>[] }[] } | null = null;

    for (const form of masterItems) {
      const rawLayerConfig = form.fields.LayerConfig as string | undefined;
      if (!rawLayerConfig) continue;
      try {
        const parsed = JSON.parse(rawLayerConfig) as { layers: Record<string, unknown>[]; manualBranches?: { name?: string; label?: string; layers?: Record<string, unknown>[] }[] };
        const searchableLayers = [
          ...(parsed.layers ?? []),
          ...((parsed.manualBranches ?? []).flatMap((branch) => branch.layers ?? [])),
        ];
        for (const layer of searchableLayers) {
          if (layer.publicToken === token) {
            foundToken = layer;
            foundFormTitle = form.fields.Title as string;
            foundValidityRule = form.fields[VALIDITY_RULE_COLUMN];
            foundLayerNumber = layer.layerNumber as number;
            layerConfig = parsed;
            break;
          }
        }
      } catch { /* invalid JSON, skip */ }
      if (foundToken) break;
    }

    if (!foundToken) return res.status(404).json({ error: "Token not found" });
    // Expiry is no longer a property of the layer alone — a layer may read its
    // deadline out of the submission's own answers — so it is settled below,
    // once the record is in hand, by denyLayerItemAccess.

    // The caller must provide the response item ID
    const responseItemId = req.query.responseItemId ? Number(req.query.responseItemId) : undefined;
    if (!responseItemId) return res.status(400).json({ error: "Missing responseItemId query parameter" });

    const responseListName = await resolveResponseListName(graphToken, foundFormTitle);
    const responseItem = await queryListItemById(graphToken, responseListName, String(responseItemId));
    // A missing record is not answered yet: an old link has to be told the same
    // thing whether or not the id it carried was real.
    const allFields = responseItem?.fields || {};

    // A link minted before review links were bound to their submission carries
    // no `k`, and cannot be given one now. Rather than strand the reviewer, mail
    // a fresh bound link to the address this layer was actually sent to and show
    // the clicker nothing — the id they arrived with is the untrusted part, so it
    // decides only who is written to. See _utils/linkReissue.ts.
    const linkToken = firstQueryValue(req.query.k);
    if (!linkToken) {
      if (responseItem) {
        await reissueReviewLink({
          graphToken,
          responseListName,
          responseItemId: responseItem.id,
          fields: allFields,
          layerNumber: foundLayerNumber,
          layer: foundToken,
          formTitle: foundFormTitle,
          formSlug: "",
          totalLayers: layerConfig?.layers?.length ?? 0,
          baseUrl: getApplicationBaseUrl(),
        });
      }
      return res.status(410).json({ error: LINK_REPLACED_MESSAGE, linkReplaced: true });
    }

    // Past here a record that does not exist and one the link does not cover are
    // told the same thing, so the id cannot be probed for which rows are real.
    // This is also the read path's first access check of any kind: it previously
    // served whatever id it was handed, including submissions already finished.
    const viewDenial = !responseItem
      ? "link-mismatch" as const
      : denyLayerItemAccess({
        layerNumber: foundLayerNumber,
        intent: "read",
        linkToken,
        storedLinkToken: readLinkToken(allFields, foundLayerNumber),
        layer: foundToken,
        fields: allFields,
        validityRule: parseValidityRule(foundValidityRule),
        currentLayer: allFields.CurrentLayer || allFields.CurrentApprovalLayer,
        layerStatus: allFields[`L${foundLayerNumber}_Status`],
        formStatus: allFields.FormStatus || allFields.Status,
      });
    if (viewDenial) {
      logWarn("api:evaluate:get", "Refused a review link for a submission it does not cover", {
        layerNumber: foundLayerNumber,
        responseItemId,
        reason: viewDenial,
      });
      return res.status(403).json({
        error: viewDenial === "expired" ? LINK_EXPIRED_MESSAGE : LINK_MISMATCH_MESSAGE,
      });
    }

    // Filter fields based on layer visibility
    const visibleFields: Record<string, unknown> = {};
    const selectedBranch = typeof allFields.SelectedBranch === "string" ? allFields.SelectedBranch.trim().toLowerCase() : "";
    const activeLayers = (() => {
      if (selectedBranch && layerConfig?.manualBranches?.length) {
        const branch = layerConfig.manualBranches.find((b) =>
          [b.name, b.label].some((candidate) => typeof candidate === "string" && candidate.trim().toLowerCase() === selectedBranch)
        );
        if (branch?.layers?.length) return branch.layers;
      }
      return layerConfig?.layers ?? [];
    })();
    const previousLayerSummaries = activeLayers
      .filter((layer) => Number(layer.layerNumber) < foundLayerNumber)
      .map((layer) => ({
        layerNumber: layer.layerNumber,
        type: layer.type,
        title: typeof layer.title === "string" ? layer.title : "",
        description: typeof layer.description === "string" ? layer.description : "",
        surveyElements: Array.isArray(layer.surveyElements) ? layer.surveyElements : [],
      }));

    // Include submission metadata always
    for (const key of [REFERENCE_NO_FIELD, "Title", "SubmittedBy", "SubmittedAt", "FormVersion", "FormID", "Status", "FormStatus", "CurrentLayer", "CurrentApprovalLayer"]) {
      if (allFields[key] !== undefined) visibleFields[key] = allFields[key];
    }

    // Include submitted form fields, but not workflow/system columns.
    for (const [key, value] of Object.entries(allFields)) {
      if (!isWorkflowField(key) && value !== null && value !== undefined) {
        visibleFields[key] = value;
      }
    }

    // Include previous layer results (layers < current layer)
    if (activeLayers.length > 0) {
      for (const layer of activeLayers) {
        const n = layer.layerNumber as number;
        if (n < foundLayerNumber) {
          visibleFields[`L${n}_Status`] = allFields[`L${n}_Status`];
          visibleFields[`L${n}_Email`] = allFields[`L${n}_Email`];
          visibleFields[`L${n}_ActedBy`] = allFields[`L${n}_ActedBy`];
          visibleFields[`L${n}_ActedByName`] = allFields[`L${n}_ActedByName`];
          visibleFields[`L${n}_ActedByPosition`] = allFields[`L${n}_ActedByPosition`];
          visibleFields[`L${n}_SignedAt`] = allFields[`L${n}_SignedAt`];
        } else if (n === foundLayerNumber) {
          // Current layer — include status, and once it is decided, who signed
          // it: a link opened after the fact shows the sign-off it already has.
          visibleFields[`L${n}_Status`] = allFields[`L${n}_Status`];
          visibleFields[`L${n}_Email`] = allFields[`L${n}_Email`];
          visibleFields[`L${n}_ActedBy`] = allFields[`L${n}_ActedBy`];
          visibleFields[`L${n}_ActedByName`] = allFields[`L${n}_ActedByName`];
          visibleFields[`L${n}_ActedByPosition`] = allFields[`L${n}_ActedByPosition`];
          visibleFields[`L${n}_SignedAt`] = allFields[`L${n}_SignedAt`];
        }
        // Future layers (n > foundLayerNumber) — HIDDEN
      }

      // Evaluation data for previous layers, plus this link's own layer so a
      // completed layer can show its answers, locked, under the success notice.
      const rawEvalData = allFields.EvaluationData as string | undefined;
      if (rawEvalData) {
        try {
          const allEval = JSON.parse(rawEvalData) as Record<string, unknown>;
          const visibleEval: Record<string, unknown> = {};
          for (const layer of activeLayers) {
            const n = layer.layerNumber as number;
            if (n <= foundLayerNumber && allEval[String(n)]) {
              visibleEval[String(n)] = allEval[String(n)];
            }
          }
          visibleFields.EvaluationData = JSON.stringify(visibleEval);
        } catch { /* invalid JSON, skip */ }
      }
    }

    // A request for one attached file rides on the same checks as the page
    // itself, and may only name a file among the values just gathered.
    const requestedFile = firstQueryValue(req.query.file);
    if (requestedFile) {
      return sendReviewFile(res, requestedFile, visibleFields, { layerNumber: foundLayerNumber, responseItemId });
    }

    let surveyJson: unknown = null;
    let versionMeta: Record<string, unknown> = {};
    const formVersion = String(allFields.FormVersion || "");
    if (formVersion) {
      const versionRow = (await queryWebFormVersion(graphToken, foundFormTitle, formVersion))?.fields;
      const parsedVersion = parseVersionPayload(versionRow?.SurveyJSON);
      surveyJson = parsedVersion.surveyJson || parseSurveyJson(versionRow?.SurveyJSON);
      versionMeta = parsedVersion.meta;
    }
    const mediaSrcByField = await buildMediaSrcByField(surveyJson, visibleFields);

    return res.status(200).json({
      success: true,
      data: {
        formTitle: foundFormTitle,
        layerNumber: foundLayerNumber,
        totalLayers: activeLayers.length || 0,
        layerType: foundToken.type || "approval",
        layerTitle: foundToken.title || "",
        layerDescription: foundToken.description || "",
        layerStatus: allFields[`L${foundLayerNumber}_Status`] || "",
        formStatus: allFields.FormStatus || allFields.Status || "",
        surveyElements: Array.isArray(foundToken.surveyElements) ? foundToken.surveyElements : [],
        previousLayerSummaries,
        confirmationLabel: foundToken.confirmationLabel || "",
        confirmationType: foundToken.confirmationType || "",
        surveyJson,
        logoUrl: typeof versionMeta.logoUrl === "string" ? versionMeta.logoUrl : "",
        mediaSrcByField,
        fields: visibleFields,
      },
    });
  } catch (err) {
    logError("api:evaluate:get", "Failed to load public evaluation data", err);
    return res.status(500).json({ error: "Internal server error. Please try again." });
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  setCorsHeaders(res);

  if (req.method === "OPTIONS") return res.status(200).end();

  const auth = validateApiKey(req.headers as Record<string, string | string[] | undefined>);
  if (!auth.valid) return res.status(401).json({ error: auth.reason });
  if (req.method === "GET") {
    return handleGet(req, res);
  }
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const { token, layerNumber, formTitle, responseItemId, fields, action, signature, rejection, linkToken } = req.body;
  // The page was opened with `k` in its URL and hands it back here, so acting
  // is held to the same binding as looking. A post without one came from a page
  // loaded before links were bound; it is refused rather than trusted.
  const suppliedLinkToken = typeof linkToken === "string" ? linkToken.trim() : "";
  const safeResponseItemId = Number(responseItemId);
  if (!safeResponseItemId) return res.status(400).json({ error: "Invalid responseItemId" });

  // Validate required fields
  if (!token || typeof token !== "string") {
    return res.status(400).json({ error: "Missing or invalid public token" });
  }
  if (!formTitle || typeof formTitle !== "string") {
    return res.status(400).json({ error: "Missing or invalid formTitle" });
  }
  if (!layerNumber || typeof layerNumber !== "number") {
    return res.status(400).json({ error: "Missing or invalid layerNumber" });
  }
  if (typeof action !== "string" || !["approve", "reject", "confirm"].includes(action)) {
    return res.status(400).json({ error: "action must be 'approve', 'reject', or 'confirm'" });
  }

  try {
    const graphToken = await getGraphToken();

    // 1. Load Master Form to find the layer config + validate token
    const formConfig = (await queryMasterFormByTitle(graphToken, formTitle))?.fields;
    if (!formConfig) return res.status(404).json({ error: "Form not found" });

    // Parse LayerConfig
    let layerConfigParsed: { layers: Record<string, unknown>[]; manualBranches?: { name?: string; label?: string; layers?: Record<string, unknown>[] }[] } | null = null;
    const rawLayerConfig = formConfig.LayerConfig as string | undefined;
    if (rawLayerConfig) {
      try { layerConfigParsed = JSON.parse(rawLayerConfig); } catch { /* invalid JSON, fall through */ }
    }
    if (!layerConfigParsed?.layers) return res.status(400).json({ error: "Form has no layer config" });

    // Find the layer by number
    const searchableLayers = [
      ...(layerConfigParsed.layers ?? []),
      ...((layerConfigParsed.manualBranches ?? []).flatMap((branch) => branch.layers ?? [])),
    ];
    const layer = searchableLayers.find((l) => l.layerNumber === layerNumber && l.publicToken === token) as Record<string, unknown> | undefined;
    if (!layer) return res.status(404).json({ error: `Layer ${layerNumber} not found in config` });

    // Expiry may be read from the submission's own answers rather than the
    // layer, so it is settled by denyLayerItemAccess below with the record in hand.

    // 2. Fetch the response item using Graph API
    const responseListName = await resolveResponseListName(graphToken, formTitle);
    const responseItem = await queryListItemById(graphToken, responseListName, String(safeResponseItemId));
    if (!responseItem) return res.status(404).json({ error: "Response item not found" });
    // Shared with the read path above so what a link may show and what it may
    // approve cannot drift apart. See _utils/layerItemAccess.ts.
    const actDenial = denyLayerItemAccess({
      layerNumber,
      intent: "act",
      linkToken: suppliedLinkToken,
      storedLinkToken: readLinkToken(responseItem.fields, layerNumber),
      layer,
      fields: responseItem.fields,
      validityRule: parseValidityRule(formConfig?.[VALIDITY_RULE_COLUMN]),
      currentLayer: responseItem.fields.CurrentLayer || responseItem.fields.CurrentApprovalLayer,
      layerStatus: responseItem.fields[`L${layerNumber}_Status`],
      formStatus: responseItem.fields.FormStatus || responseItem.fields.Status,
    });
    if (actDenial === "link-mismatch") {
      logWarn("api:evaluate", "Refused an action from a link that does not cover this submission", {
        layerNumber,
        responseItemId: safeResponseItemId,
      });
      return res.status(403).json({
        error: suppliedLinkToken ? LINK_MISMATCH_MESSAGE : LINK_REPLACED_MESSAGE,
      });
    }
    if (actDenial === "expired") {
      return res.status(403).json({ error: LINK_EXPIRED_MESSAGE });
    }
    if (actDenial === "already-completed") {
      return res.status(409).json({ error: "This layer has already been completed and cannot be submitted again." });
    }
    if (actDenial === "not-current-layer") {
      return res.status(409).json({ error: "This evaluation link is no longer active for the current workflow layer." });
    }

    // A ticket signed at submit time expires in hours; a run can sit at a later
    // layer for weeks. Whether this is a rehearsal is therefore recovered off
    // the stored row, never off the request.
    const testDispatch = testRunDispatchFor(responseItem.fields);
    const isTestRun = testDispatch.kind !== "production";
    const trailDeps: TestRunStepDeps = { readItem: queryListItemById, updateFields: updateListItemFields };

    const selectedBranch = typeof responseItem.fields.SelectedBranch === "string" ? responseItem.fields.SelectedBranch.trim().toLowerCase() : "";
    const activeLayers = (() => {
      if (selectedBranch && layerConfigParsed?.manualBranches?.length) {
        const branch = layerConfigParsed.manualBranches.find((b) =>
          [b.name, b.label].some((candidate) => typeof candidate === "string" && candidate.trim().toLowerCase() === selectedBranch)
        );
        if (branch?.layers?.length) return branch.layers;
      }
      return layerConfigParsed?.layers ?? [];
    })();

    // 3. Build update payload based on action
    const updates: Record<string, unknown> = {};
    let notificationNextLayer: Record<string, unknown> | undefined;
    const now = new Date().toISOString();

    // Record who acted, a rejection included, so the record can say who
    // signed. A public token identifies a layer, not a person, so the actor is
    // only knowable when the layer had exactly one possible actor: with several
    // sharing a layer we cannot tell which of them clicked, and guessing would
    // put a name against a decision they may not have made — leave it blank.
    // (Signed-in decisions are written from the browser and stamped there; see
    // src/utils/layerSigner.ts.)
    const layerActors = layerActorEmails(responseItem.fields, layerNumber);
    const actedByEmail = layerActors.length === 1 && !responseItem.fields[`L${layerNumber}_ActedBy`]
      ? layerActors[0]
      : "";

    if (action === "approve" || action === "confirm") {
      updates[`L${layerNumber}_Status`] = action === "approve" ? "Approved" : "Confirmed";
      updates[`L${layerNumber}_SignedAt`] = now;
      if (signature) updates[`L${layerNumber}_Signature`] = signature;

      // For evaluation layers: also write to EvaluationData JSON
      if (layer.type === "evaluation" && fields) {
        // Read existing EvaluationData if any
        let evalData: Record<string, unknown> = {};
        if (responseItem.fields.EvaluationData) {
          try { evalData = JSON.parse(responseItem.fields.EvaluationData as string); } catch { /* invalid JSON, start fresh */ }
        }
        evalData[String(layerNumber)] = {
          confirmerEmail: "SYSTEM",
          confirmerName: null,
          confirmedAt: now,
          status: "confirmed",
          fields: fields,
          signatureUrl: signature || null,
        };
        updates.EvaluationData = JSON.stringify(evalData);
      }

      // Advance to next layer or complete
      const sortedLayers = [...activeLayers].sort((a, b) => Number(a.layerNumber) - Number(b.layerNumber));
      const currentIndex = sortedLayers.findIndex((candidate) => candidate.layerNumber === layerNumber);
      const nextLayer = currentIndex >= 0 ? sortedLayers[currentIndex + 1] : sortedLayers.find((candidate) => Number(candidate.layerNumber) > layerNumber);
      notificationNextLayer = nextLayer;
      if (nextLayer) {
        updates.CurrentLayer = nextLayer.layerNumber;
        updates.CurrentApprovalLayer = nextLayer.layerNumber;
        updates.FormStatus = "In Review";
        // The link the next reviewer is about to be emailed is bound to this
        // submission, so its binding is written in the same breath as the
        // advance — the record can never be waiting at a public layer that has
        // no token for it. Re-minted per layer: finishing one does not open the
        // next.
        if (String(nextLayer.authMode || "") === "public" && String(nextLayer.publicToken || "").trim()) {
          updates[linkTokenField(Number(nextLayer.layerNumber))] = mintLinkToken();
        }
      } else {
        updates.FormStatus = "Completed";
        updates.CurrentLayer = layerNumber;
        updates.CurrentApprovalLayer = layerNumber;
      }
    } else if (action === "reject") {
      updates[`L${layerNumber}_Status`] = "Rejected";
      updates[`L${layerNumber}_SignedAt`] = now;
      if (rejection) updates[`L${layerNumber}_Rejection`] = rejection;
      updates.FormStatus = "Rejected";
      updates.Status = "Rejected";
      updates.CurrentLayer = layerNumber;
      updates.CurrentApprovalLayer = layerNumber;
      for (const futureLayer of activeLayers) {
        const n = Number(futureLayer.layerNumber);
        if (n <= layerNumber) continue;
        updates[`L${n}_Status`] = rejectedAtLayerStatus(layerNumber);
      }
    }

    // 4. Update the response item
    await updateListItemFields(graphToken, responseListName, responseItem.id, updates);

    if (actedByEmail) {
      // Patched on their own, after the decision, and allowed to fail: a form
      // whose response list predates these columns must still record the
      // decision, and one unknown column fails a whole Graph patch.
      await updateListItemFields(graphToken, responseListName, responseItem.id, {
        [`L${layerNumber}_ActedBy`]: actedByEmail,
      }).catch((error) => {
        logWarn("api:evaluate", "Could not record who acted on the layer", {
          formTitle,
          layerNumber,
          errorMessage: error instanceof Error ? error.message : String(error),
        });
      });

      // The name and post the decision is signed with, stamped now rather than
      // looked up whenever the record is read: a promotion next year must not
      // rewrite who signed this. A form published before these columns simply
      // prints the layer title as the position.
      const signerStamp = await signerStampFor(graphToken, layerNumber, actedByEmail);
      if (Object.keys(signerStamp).length > 0) {
        await updateListItemFields(graphToken, responseListName, responseItem.id, signerStamp).catch((error) => {
          logWarn("api:evaluate", "Could not record the signer's name and position", {
            formTitle,
            layerNumber,
            errorMessage: error instanceof Error ? error.message : String(error),
          });
        });
      }
    }

    if (isTestRun) {
      const decisionSteps: Omit<TestRunStep, "at">[] = [{
        step: `layer-${layerNumber}-decision`,
        label: `Layer ${layerNumber} decision recorded`,
        status: "pass",
        detail: `${action} by ${actedByEmail || String(responseItem.fields[`L${layerNumber}_ActedBy`] || "") || "the public link holder"}`,
        order: 10 * layerNumber + 2,
      }];
      if (!notificationNextLayer) {
        decisionSteps.push({
          step: "final-status",
          label: "Final status set",
          status: "pass",
          detail: String(updates.FormStatus || ""),
          order: 1000,
        });
      }
      await recordTestRunSteps(graphToken, responseListName, String(responseItem.id), decisionSteps, trailDeps);
    }

    if (notificationNextLayer) {
      const nextLayerNumber = Number(notificationNextLayer.layerNumber);
      // A shared next layer has no holder yet — its L{n}_Email is blank until
      // someone claims it — so fall back to everyone the config names.
      const recipients = nextLayerRecipients(
        notificationNextLayer,
        String(responseItem.fields[`L${nextLayerNumber}_Email`] || ""),
      );
      if (testDispatch.kind === "blocked") {
        // A test row with no usable redirect address. Falling back to the real
        // assignee would mail a real approver from a rehearsal, so nothing goes.
        logWarn("api:evaluate", "Test run has no usable redirect address; refusing to send the next layer's email", {
          formTitle,
          responseItemId: safeResponseItemId,
          layer: nextLayerNumber,
        });
        await recordTestRunSteps(graphToken, responseListName, String(responseItem.id), [{
          step: `layer-${nextLayerNumber}-email`,
          label: `Layer ${nextLayerNumber} email sent`,
          status: "fail",
          detail: "Not sent: this test run has no usable test address",
          order: 10 * nextLayerNumber + 1,
        }], trailDeps);
      } else if (recipients.length > 0) {
        const appBaseUrl = getApplicationBaseUrl();
        const formSlug = String(formConfig.Slug || "").trim();
        const publicToken = String(notificationNextLayer.publicToken || "").trim();
        const isPublicNextLayer = notificationNextLayer.authMode === "public" && Boolean(publicToken);
        // Written into `updates` above, so read from there rather than from the
        // copy of the item fetched before the advance.
        const nextLinkToken = String(
          updates[linkTokenField(nextLayerNumber)]
          || readLinkToken(responseItem.fields, nextLayerNumber),
        );
        const reviewLink = notificationNextLayer.authMode === "public" && publicToken
          ? `${appBaseUrl}/eval/${encodeURIComponent(publicToken)}?item=${safeResponseItemId}`
            + (nextLinkToken ? `&k=${encodeURIComponent(nextLinkToken)}` : "")
          : `${appBaseUrl}/eval/${encodeURIComponent(formSlug)}/${safeResponseItemId}/${nextLayerNumber}`;
        const submittedAt = String(responseItem.fields.Created || "");
        // Layer 2 only: the person who submitted is copied, when the form has it switched on.
        const cc = ccForLayerEmail({
          enabled: parseCcSubmitter(formConfig?.[CC_SUBMITTER_COLUMN]),
          layer: nextLayerNumber,
          submittedBy: responseItem.fields.SubmittedBy,
          recipients,
        });
        try {
          await scheduleOrDeliverWorkflowEmail(
            graphToken,
            {
              ...buildWorkflowActionEmail({
              formTitle,
              submittedBy: String(responseItem.fields.SubmittedBy || "Public respondent"),
              responseItemId: safeResponseItemId,
              layer: nextLayerNumber,
              totalLayers: activeLayers.length,
              recipient: recipients,
              layerType: notificationNextLayer.type === "evaluation" ? "evaluation" : "approval",
              reviewLink,
              authMode: isPublicNextLayer ? "public" : "365",
              submittedAt,
              referenceNo: String(responseItem.fields[REFERENCE_NO_FIELD] || ""),
              }),
              ...(cc.length ? { cc } : {}),
            },
            {
              listTitle: responseListName,
              responseItemId: responseItem.id,
              layer: nextLayerNumber,
              testRun: testDispatch.kind === "redirect" ? testDispatch.redirect : undefined,
            },
            notificationNextLayer.type === "evaluation"
              ? notificationNextLayer.emailSchedule as WorkflowEmailScheduleConfig | undefined
              : undefined,
            {
              layer: nextLayerNumber,
              layerType: notificationNextLayer.type === "evaluation" ? "evaluation" : "approval",
              totalLayers: activeLayers.length,
              reviewLink,
              submittedBy: String(responseItem.fields.SubmittedBy || "Public respondent"),
              authMode: isPublicNextLayer ? "public" : "365",
              submittedAt,
            },
          );
          if (testDispatch.kind === "redirect") {
            await recordTestRunSteps(graphToken, responseListName, String(responseItem.id), [{
              step: `layer-${nextLayerNumber}-email`,
              label: `Layer ${nextLayerNumber} email sent`,
              status: "pass",
              detail: `to ${testDispatch.redirect.testEmail}`,
              order: 10 * nextLayerNumber + 1,
            }], trailDeps);
          }
        } catch (emailError) {
          logWarn("api:evaluate", "Next workflow email delivery failed", {
            formTitle,
            responseItemId: safeResponseItemId,
            layer: nextLayerNumber,
            errorMessage: emailError instanceof Error ? emailError.message : String(emailError),
          });
          if (testDispatch.kind === "redirect") {
            await recordTestRunSteps(graphToken, responseListName, String(responseItem.id), [{
              step: `layer-${nextLayerNumber}-email`,
              label: `Layer ${nextLayerNumber} email sent`,
              status: "fail",
              detail: emailError instanceof Error ? emailError.message.slice(0, 250) : String(emailError).slice(0, 250),
              order: 10 * nextLayerNumber + 1,
            }], trailDeps);
          }
        }
      }
    }

    return res.status(200).json({ success: true });
  } catch (err) {
    logError("api:evaluate", "Failed to submit public evaluation action", err);
    return res.status(500).json({ error: "Internal server error. Please try again." });
  }
}
