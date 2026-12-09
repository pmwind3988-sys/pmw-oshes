import { describe, expect, it } from "vitest";
import { buildWorkflowActionEmail, RESEND_SUBJECT_TAG } from "./workflowEmail.js";

const base = {
  formTitle: "PERMIT TO WORK",
  submittedBy: "syahid@pmw-group.com",
  responseItemId: 35,
  layer: 2,
  totalLayers: 3,
  recipient: "pmw.oshesweb@pmw-group.com",
  layerType: "evaluation" as const,
  reviewLink: "https://pmw-oshes.vercel.app/eval/abc?item=35&k=secret-token",
  authMode: "public" as const,
  referenceNo: "PTW-091226-0001",
};

describe("resend labels", () => {
  it("leaves an ordinary layer email unlabelled", () => {
    const mail = buildWorkflowActionEmail(base);
    expect(mail.subject).not.toContain(RESEND_SUBJECT_TAG);
    expect(mail.body).not.toContain("Automated resend");
  });

  it("tags the subject and shows the banner on a resend", () => {
    const mail = buildWorkflowActionEmail({ ...base, resend: true });
    expect(mail.subject.startsWith(RESEND_SUBJECT_TAG)).toBe(true);
    expect(mail.body).toContain("Automated resend · correction");
    expect(mail.body).toContain("secret-token");
  });

  it("gives the requester's copy the same link and copy button as the original", () => {
    const mail = buildWorkflowActionEmail({ ...base, recipient: base.submittedBy, resend: true, submitterCopy: true });
    expect(mail.subject.startsWith(RESEND_SUBJECT_TAG)).toBe(true);
    expect(mail.body).toContain("secret-token");
    expect(mail.body).toContain("Copy link to share");
    expect(mail.body).toContain("Or open it myself");
    expect(mail.body).toContain("the copy was missed");
  });
});
