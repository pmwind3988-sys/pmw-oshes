/**
 * One-click set-up of the Toolbox Form: what the form builder would write when
 * the form is built and published there, so nobody has to get the question
 * names right by hand. Runs in the browser with the signed-in admin's token.
 *
 * Writes, in this order (the form only appears once the last step lands):
 *  1. the responses list "Toolbox Form", with a column per answer plus the
 *     workflow and PDPA columns every response list carries;
 *  2. a "Web Form Versions" row holding the published questions;
 *  3. the "Master Form" row that puts it in the forms list, public, with no
 *     approval layers.
 * A column a list doesn't have is left out rather than failing the write.
 * Editing and republishing in the form builder afterwards keeps working as
 * long as the question names stay the same.
 */
import { OSHES_LISTS } from "../../config/oshes";
import {
  PDPA_COLUMN_SPECS, SP_FIELD_KIND, ensureColumns, ensureListSchema, ensureReferenceNoColumn, ensureWorkflowColumns,
  getSharePointColumnKeyResolver, spGet, spPost, type SpColumnSpec,
} from "../formBuilderSP";
import { TOOLBOX_FACTORIES, TOOLBOX_FIELDS, TOOLBOX_FORM_TITLE } from "./config";

const SP_SITE_URL = (import.meta.env.VITE_SP_SITE_URL as string || "").replace(/\/$/, "");
const listUrl = (title: string) => `${SP_SITE_URL}/_api/web/lists/getbytitle('${encodeURIComponent(title.replace(/'/g, "''"))}')`;

export const TOOLBOX_SLUG = "toolbox-form";
export const TOOLBOX_CODE = "TBX";
export const TOOLBOX_VERSION = "1.0";
export const TOOLBOX_PUBLISH_KEY = "production";

/** The questions, in the shape the form builder publishes. */
export function toolboxSurveyJson(): Record<string, unknown> {
  const f = TOOLBOX_FIELDS;
  return {
    title: TOOLBOX_FORM_TITLE,
    description: "Log the toolbox you are taking out.",
    pages: [
      {
        name: "page1",
        elements: [
          { type: "text", name: f.toolboxType, title: "Toolbox type", readOnly: true, description: "Set by OSHES." },
          { type: "text", name: f.sessionAt, title: "Date & time", inputType: "datetime-local", readOnly: true, description: "Set by OSHES." },
          { type: "text", name: f.conductedBy, title: "Conducted by", readOnly: true, startWithNewLine: false, description: "Set by OSHES." },
          { type: "text", name: f.fullName, title: "Full name", isRequired: true },
          { type: "text", name: f.passportIc, title: "Passport / IC no.", isRequired: true },
          { type: "dropdown", name: f.factory, title: "Factory", isRequired: true, choices: [...TOOLBOX_FACTORIES] },
          { type: "signaturepad", name: f.signature, title: "Signature", isRequired: true },
        ],
      },
    ],
  };
}

export function toolboxLayerConfig(): Record<string, unknown> {
  return { version: "1.0", code: TOOLBOX_CODE, isPublic: true, layers: [] };
}

/**
 * Written by `api/submit-form.ts` on every submission (`buildSubmissionFields`
 * and `isCoreSubmissionField`). The server refuses the whole submission when a
 * list lacks one, so every one must exist before the first worker submits.
 */
export const TOOLBOX_CORE_COLUMNS: SpColumnSpec[] = [
  { n: "SubmittedAt", k: SP_FIELD_KIND.dateTime },
  { n: "SubmittedBy", k: SP_FIELD_KIND.text },
  { n: "FormVersion", k: SP_FIELD_KIND.text },
  { n: "PublishKey", k: SP_FIELD_KIND.text },
  { n: "FormID", k: SP_FIELD_KIND.text },
  { n: "RawJSON", k: SP_FIELD_KIND.note, ml: true },
];

/** Columns of the responses list. */
export function toolboxResponseColumns(): SpColumnSpec[] {
  const f = TOOLBOX_FIELDS;
  return [
    { n: f.fullName, k: SP_FIELD_KIND.text },
    { n: f.passportIc, k: SP_FIELD_KIND.text },
    { n: f.factory, k: SP_FIELD_KIND.choice, choices: [...TOOLBOX_FACTORIES] },
    { n: f.toolboxType, k: SP_FIELD_KIND.text },
    { n: f.sessionAt, k: SP_FIELD_KIND.dateTime },
    { n: f.conductedBy, k: SP_FIELD_KIND.text },
    // A URL column: the server stores the signature picture and links it here.
    { n: f.signature, k: SP_FIELD_KIND.image },
    ...TOOLBOX_CORE_COLUMNS,
    ...PDPA_COLUMN_SPECS,
  ];
}

export function toolboxVersionFields(publishedBy: string, now: Date): Record<string, unknown> {
  return {
    Title: `${TOOLBOX_FORM_TITLE} v${TOOLBOX_VERSION}`,
    FormTitle: TOOLBOX_FORM_TITLE,
    FormSlug: TOOLBOX_SLUG,
    FormVersion: TOOLBOX_VERSION,
    PublishKey: TOOLBOX_PUBLISH_KEY,
    PublishLabel: "Production",
    PublishStatus: "on",
    PublishedBy: publishedBy,
    PublishedAt: now.toISOString(),
    SurveyJSON: JSON.stringify({
      surveyJson: toolboxSurveyJson(),
      meta: {},
      layerConfig: toolboxLayerConfig(),
      publishLabel: "Production",
    }),
  };
}

export function toolboxMasterFields(): Record<string, unknown> {
  return {
    Title: TOOLBOX_FORM_TITLE,
    FormID: TOOLBOX_CODE,
    Slug: TOOLBOX_SLUG,
    CurrentVersion: TOOLBOX_VERSION,
    CurrentPublishKey: TOOLBOX_PUBLISH_KEY,
    CurrentPublishLabel: "Production",
    NumberOfApprovalLayer: 0,
    IsPublished: true,
    IsPublic: true,
    LayerConfig: JSON.stringify(toolboxLayerConfig()),
  };
}

/** Keep only the fields the list has a column for, under their real column names. */
export function onlyExistingColumns(
  fields: Record<string, unknown>,
  resolve: (name: string) => string | null,
): { body: Record<string, unknown>; skipped: string[] } {
  const body: Record<string, unknown> = {};
  const skipped: string[] = [];
  for (const [name, value] of Object.entries(fields)) {
    const key = name === "Title" ? "Title" : resolve(name);
    if (key) body[key] = value;
    else skipped.push(name);
  }
  return { body, skipped };
}

export type SetupResult = { status: "exists" } | { status: "created"; skipped: string[] };

export async function masterRowExists(token: string): Promise<boolean> {
  const filter = encodeURIComponent(`Title eq '${TOOLBOX_FORM_TITLE}'`);
  const data = (await spGet(token, `${listUrl(OSHES_LISTS.masterForm)}/items?$select=Id&$filter=${filter}&$top=1`)) as { value?: unknown[] };
  return (data.value ?? []).length > 0;
}

async function addRow(token: string, list: string, fields: Record<string, unknown>): Promise<string[]> {
  const resolve = await getSharePointColumnKeyResolver(token, list);
  const { body, skipped } = onlyExistingColumns(fields, resolve);
  await spPost(token, `${listUrl(list)}/items`, body);
  return skipped;
}

/** The responses list and every column a submission writes. Safe to run again. */
export async function ensureToolboxResponseList(token: string): Promise<void> {
  await ensureListSchema(token, {
    title: TOOLBOX_FORM_TITLE,
    description: "Toolbox Form submissions",
    columns: toolboxResponseColumns(),
  });
  await ensureWorkflowColumns(token, TOOLBOX_FORM_TITLE, 0);
  await ensureColumns(token, TOOLBOX_FORM_TITLE, PDPA_COLUMN_SPECS);
  await ensureReferenceNoColumn(token, TOOLBOX_FORM_TITLE).catch(() => undefined);
}

/**
 * Create and publish the form, or — when it already exists — only make sure
 * its responses list has every column, which repairs a list made before a
 * column was added here.
 */
export async function setupToolboxForm(token: string, publishedBy: string, now = new Date()): Promise<SetupResult> {
  await ensureToolboxResponseList(token);
  if (await masterRowExists(token)) return { status: "exists" };

  // A retry after a half-finished run must not publish the version twice.
  const versionFilter = encodeURIComponent(`FormTitle eq '${TOOLBOX_FORM_TITLE}' and FormVersion eq '${TOOLBOX_VERSION}'`);
  const versions = (await spGet(token, `${listUrl(OSHES_LISTS.versions)}/items?$select=Id&$filter=${versionFilter}&$top=1`)) as { value?: unknown[] };
  const skippedVersion = (versions.value ?? []).length > 0
    ? []
    : await addRow(token, OSHES_LISTS.versions, toolboxVersionFields(publishedBy, now));
  const skippedMaster = await addRow(token, OSHES_LISTS.masterForm, toolboxMasterFields());
  return { status: "created", skipped: [...skippedVersion, ...skippedMaster] };
}
