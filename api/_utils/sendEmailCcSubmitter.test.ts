/**
 * The signed-in sign-off sends its layer email through `api/send-email.ts`.
 * The submitter CC is decided there from the stored rows: the form's switch and
 * the response row's SubmittedBy, never anything the browser sends.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkflowEmailMessage } from "./workflowEmail.js";

const graph = vi.hoisted(() => ({
  getGraphToken: vi.fn(async () => "tok"),
  queryListItemById: vi.fn(async (): Promise<{ id: string; fields: Record<string, unknown> } | null> => null),
  queryMasterFormByTitle: vi.fn(async (): Promise<{ id: string; fields: Record<string, unknown> } | null> => null),
}));
const mail = vi.hoisted(() => ({
  sendGraphEmail: vi.fn(async () => {}),
  deliverWorkflowEmail: vi.fn(async () => ({})),
  resolveOshesFormSender: vi.fn(() => "oshes@pmw-group.com"),
  buildWorkflowActionEmail: vi.fn((p: { recipient: string[] }) => ({ to: p.recipient, subject: "s", body: "b" })),
}));

vi.mock("./graphClient.js", () => graph);
vi.mock("./auth.js", () => ({ setCorsHeaders: vi.fn(), validateApiKey: vi.fn(() => ({ valid: true })) }));
vi.mock("./logger.js", () => ({ logError: vi.fn(), logWarn: vi.fn() }));
vi.mock("./workflowEmail.js", () => mail);

const handler = (await import("../send-email.js")).default;

const res = () => {
  const self = { status: () => self, json: () => {}, setHeader() {}, end() {} };
  return self;
};

const layerMail = (layer: number) => ({
  to: "pmw.oshesweb@pmw-group.com",
  subject: "Action required",
  body: "<p>x</p>",
  workflow: { listTitle: "PERMIT TO WORK", responseItemId: 35, layer },
  layerEmail: {
    formTitle: "PERMIT TO WORK",
    submittedBy: "syahid@pmw-group.com",
    totalLayers: 3,
    layerType: "evaluation",
    reviewLink: "https://pmw-oshes.vercel.app/eval/x?item=35",
    authMode: "public",
  },
});

const sentCc = () =>
  (mail.deliverWorkflowEmail.mock.calls as unknown as [string, WorkflowEmailMessage][]).map((c) => c[1].cc);

beforeEach(() => {
  vi.clearAllMocks();
  graph.queryListItemById.mockResolvedValue({ id: "35", fields: { SubmittedBy: "syahid@pmw-group.com" } });
  graph.queryMasterFormByTitle.mockResolvedValue({ id: "1", fields: { CcSubmitterLayer2: true } });
});

describe("send-email copies the submitter on layer 2", () => {
  it("CCs the stored submitter when the form's switch is on", async () => {
    await handler({ method: "POST", headers: {}, body: layerMail(2) }, res());
    expect(sentCc()).toEqual([["syahid@pmw-group.com"]]);
  });

  it("does not CC when the switch is off", async () => {
    graph.queryMasterFormByTitle.mockResolvedValue({ id: "1", fields: { CcSubmitterLayer2: false } });
    await handler({ method: "POST", headers: {}, body: layerMail(2) }, res());
    expect(sentCc()).toEqual([undefined]);
  });

  it("never CCs on layer 3", async () => {
    await handler({ method: "POST", headers: {}, body: layerMail(3) }, res());
    expect(sentCc()).toEqual([undefined]);
    expect(graph.queryMasterFormByTitle).not.toHaveBeenCalled();
  });

  it("sends the requester's copy to the stored submitter, unlogged and uncopied", async () => {
    const body = layerMail(2);
    await handler({
      method: "POST",
      headers: {},
      body: { ...body, to: "syahid@pmw-group.com", layerEmail: { ...body.layerEmail, resend: true, submitterCopy: true } },
    }, res());
    expect(mail.deliverWorkflowEmail).not.toHaveBeenCalled();
    expect(mail.sendGraphEmail).toHaveBeenCalledTimes(1);
    expect(mail.buildWorkflowActionEmail).toHaveBeenCalledWith(expect.objectContaining({ resend: true, submitterCopy: true }));
  });

  it("refuses a requester's copy addressed to anyone else", async () => {
    const body = layerMail(2);
    await handler({
      method: "POST",
      headers: {},
      body: { ...body, to: "someone@example.com", layerEmail: { ...body.layerEmail, submitterCopy: true } },
    }, res());
    expect(mail.sendGraphEmail).not.toHaveBeenCalled();
    expect(mail.deliverWorkflowEmail).not.toHaveBeenCalled();
  });

  it("still sends, without the CC, when the switch cannot be read", async () => {
    graph.queryMasterFormByTitle.mockRejectedValue(new Error("down"));
    await handler({ method: "POST", headers: {}, body: layerMail(2) }, res());
    expect(sentCc()).toEqual([undefined]);
  });
});
