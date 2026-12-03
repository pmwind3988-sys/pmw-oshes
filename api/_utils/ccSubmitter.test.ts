import { describe, expect, it } from "vitest";
import { ccForLayerEmail, parseCcSubmitter } from "./ccSubmitter";

describe("parseCcSubmitter", () => {
  it("is on only for an explicit yes", () => {
    expect(parseCcSubmitter("true")).toBe(true);
    expect(parseCcSubmitter(true)).toBe(true);
    expect(parseCcSubmitter("Yes")).toBe(true);
    expect(parseCcSubmitter("false")).toBe(false);
    expect(parseCcSubmitter("")).toBe(false);
    expect(parseCcSubmitter(undefined)).toBe(false);
  });
});

describe("ccForLayerEmail", () => {
  const base = { enabled: true, layer: 2, submittedBy: "sup@pmw.com", recipients: ["l2@pmw.com"] };

  it("copies the submitter on the layer-2 email", () => {
    expect(ccForLayerEmail(base)).toEqual(["sup@pmw.com"]);
  });

  it("never copies on layer 1 or layer 3", () => {
    expect(ccForLayerEmail({ ...base, layer: 1 })).toEqual([]);
    expect(ccForLayerEmail({ ...base, layer: 3 })).toEqual([]);
  });

  it("does nothing when switched off", () => {
    expect(ccForLayerEmail({ ...base, enabled: false })).toEqual([]);
  });

  it("skips a guest with no email", () => {
    expect(ccForLayerEmail({ ...base, submittedBy: "GUEST" })).toEqual([]);
    expect(ccForLayerEmail({ ...base, submittedBy: "" })).toEqual([]);
  });

  it("skips a submitter who is already a layer-2 recipient", () => {
    expect(ccForLayerEmail({ ...base, recipients: ["SUP@pmw.com"] })).toEqual([]);
  });
});
