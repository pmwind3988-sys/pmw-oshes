import { describe, expect, it } from "vitest";
import { signStatementsFor } from "./pdfSignStatements";

describe("signStatementsFor", () => {
  it("returns a signature field's description, line breaks kept", () => {
    const text = "Pengakuan Pelaksana Kerja\nAcknowledgement of work performer\n\n1. Saya ...";
    expect(signStatementsFor([
      { type: "text", name: "WORK_PERFORMER_NAME", description: "Full name as on IC" },
      { type: "signaturepad", name: "workPerformerSignature", description: `  ${text}\n` },
    ])).toEqual([text]);
  });

  it("ignores signatures without a description and other fields' hints", () => {
    expect(signStatementsFor([
      { type: "signaturepad", name: "a" },
      { type: "signaturepad", name: "b", description: "   " },
      { type: "comment", name: "c", description: "Optional" },
    ])).toEqual([]);
  });

  it("finds signatures inside panels and prints a repeated statement once", () => {
    expect(signStatementsFor([
      { type: "panel", name: "p", elements: [{ type: "signaturepad", name: "s1", description: "I agree" }] },
      { type: "signaturepad", name: "s2", description: "I agree" },
    ])).toEqual(["I agree"]);
  });

  it("copes with no elements", () => {
    expect(signStatementsFor(undefined)).toEqual([]);
  });
});
