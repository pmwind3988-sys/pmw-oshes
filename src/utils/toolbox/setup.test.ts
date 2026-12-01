import { describe, expect, it } from "vitest";
import { parseForm } from "../../native/schema";
import { TOOLBOX_FIELDS } from "./config";
import {
  onlyExistingColumns, toolboxLayerConfig, toolboxMasterFields, toolboxResponseColumns, toolboxSurveyJson, toolboxVersionFields,
} from "./setup";

describe("toolbox set-up", () => {
  it("publishes every question under the name the app expects", () => {
    const form = parseForm(toolboxSurveyJson());
    const names = form.questions.map((q) => q.name).sort();
    expect(names).toEqual(Object.values(TOOLBOX_FIELDS).sort());
    expect(form.byName.get(TOOLBOX_FIELDS.fullName)?.required).toBe(true);
    expect(form.byName.get(TOOLBOX_FIELDS.passportIc)?.required).toBe(true);
    expect(form.byName.get(TOOLBOX_FIELDS.sessionAt)?.readOnly).toBe(true);
    expect(form.byName.get(TOOLBOX_FIELDS.conductedBy)?.readOnly).toBe(true);
    expect(form.byName.get(TOOLBOX_FIELDS.factory)?.required).toBe(true);
    expect(form.byName.get(TOOLBOX_FIELDS.signature)?.required).toBe(true);
    expect(form.byName.get(TOOLBOX_FIELDS.toolboxType)?.readOnly).toBe(true);
    expect(form.byName.get(TOOLBOX_FIELDS.signature)?.kind).toBe("signature");
  });

  it("is public with no approval layers", () => {
    expect(toolboxLayerConfig()).toMatchObject({ isPublic: true, layers: [] });
    expect(toolboxMasterFields()).toMatchObject({ Title: "Toolbox Form", IsPublished: true, IsPublic: true, NumberOfApprovalLayer: 0 });
  });

  it("stores the version in the shape the form page reads", () => {
    const row = toolboxVersionFields("admin@example.com", new Date("2026-12-01T00:00:00Z"));
    const parsed = JSON.parse(String(row.SurveyJSON)) as Record<string, unknown>;
    expect(parsed.surveyJson).toEqual(toolboxSurveyJson());
    expect(parsed.layerConfig).toEqual(toolboxLayerConfig());
    expect(row).toMatchObject({ FormTitle: "Toolbox Form", FormVersion: "1.0", PublishedAt: "2026-12-01T00:00:00.000Z" });
  });

  it("gives the responses list a column for every answer", () => {
    const columns = toolboxResponseColumns().map((c) => c.n);
    for (const name of Object.values(TOOLBOX_FIELDS)) expect(columns).toContain(name);
    expect(columns).toContain("PDPAConsent");
    // Every field the server writes on each submission.
    for (const core of ["SubmittedAt", "SubmittedBy", "FormVersion", "PublishKey", "FormID", "RawJSON"]) expect(columns).toContain(core);
  });

  it("writes only columns the list has, under their real names", () => {
    const resolve = (n: string) => ({ FormID: "FormID", Slug: "Slug0" } as Record<string, string>)[n] ?? null;
    const { body, skipped } = onlyExistingColumns({ Title: "T", FormID: "X", Slug: "s", Missing: 1 }, resolve);
    expect(body).toEqual({ Title: "T", FormID: "X", Slug0: "s" });
    expect(skipped).toEqual(["Missing"]);
  });
});
