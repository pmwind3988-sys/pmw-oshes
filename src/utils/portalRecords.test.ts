import { describe, expect, it } from "vitest";
import {
  bottlenecks,
  currentLayerType,
  filedBetween,
  layerActionLabel,
  queueFor,
  queueVoice,
  recordKey,
  recordMatchesQuery,
  severeRecords,
  severityTone,
  stuckRecords,
  toPortalRecord,
} from "./portalRecords";
import { describeWorkflow, resolveFormVisibility } from "./formWorkflow";
import type {
  ApprovalLayerConfig,
  CatalogueEntry,
  EvaluationLayerConfig,
  ListMetaEntry,
  Submission,
} from "../types";

const META: ListMetaEntry = { icon: "Description", color: "#000", pale: "#fff", category: "General" };

function layer(layerNumber: number, email: string, roleLabel: string, slaDays?: number): ApprovalLayerConfig {
  return {
    layerNumber,
    type: "approval",
    authMode: "365",
    assignee: { type: "user", value: email },
    confirmationType: "signature",
    allowRejectionReason: true,
    roleLabel,
    ...(slaDays === undefined ? {} : { slaDays }),
  };
}

function entry(overrides: Partial<CatalogueEntry> = {}): CatalogueEntry {
  const layers = overrides.layers ?? [
    layer(1, "nurul@pmw.gov.my", "Safety Officer"),
    layer(2, "faizal@pmw.gov.my", "Ops Manager"),
  ];
  const workflow = describeWorkflow(layers);
  const visibility = resolveFormVisibility({ masterFormIsPublic: true });
  const slaDays = overrides.slaDays ?? 3;
  return {
    listTitle: "Incident Report",
    code: "INC",
    name: "Incident Report",
    slug: "incident-report",
    chain: layers.map((l) => l.roleLabel ?? ""),
    layers,
    workflow,
    hasWorkflow: workflow.hasWorkflow,
    slaDays,
    hasSla: workflow.hasWorkflow && slaDays > 0,
    visibility,
    isPublic: visibility.isPublic,
    volume: 0,
    today: 0,
    firstApprover: "Nurul Aziz",
    ...overrides,
  };
}

function submission(overrides: Partial<Submission> = {}): Submission {
  return {
    id: "142",
    submissionId: "142",
    listTitle: "Incident Report",
    formId: "INC",
    formVersion: "1",
    title: "Fall from height",
    submittedByEmail: "sazali@marinekita.com",
    submittedAt: "2026-07-30T09:00:00.000Z",
    formStatus: "In Review",
    totalLayers: 2,
    layers: [],
    meta: META,
    submissionData: {},
    currentLayer: 1,
    ...overrides,
  };
}

const NOW = new Date("2026-07-30T15:00:00.000Z");

describe("severityTone", () => {
  it("weights the worst outcomes highest so the pill survives greyscale", () => {
    expect(severityTone("Major · LTI")).toBe("high");
    expect(severityTone("Serious")).toBe("mid");
    expect(severityTone("Minor")).toBe("low");
    expect(severityTone("")).toBe("none");
  });
});

describe("toPortalRecord", () => {
  it("builds a reference from the code, the Malaysian filing day and the item id", () => {
    const record = toPortalRecord(submission(), entry(), {}, {}, NOW);
    expect(record.reference).toBe("INC-300726-0142");
  });

  it("reads the filing day in Malaysia, not in the reader's timezone", () => {
    // 17:00 UTC on the 30th is already 01:00 on the 31st in Malaysia, so the
    // record must not appear to move a day when opened from another timezone.
    const record = toPortalRecord(submission({ submittedAt: "2026-07-30T17:00:00.000Z" }), entry(), {}, {}, NOW);
    expect(record.reference).toBe("INC-310726-0142");
  });

  it("prefers the reference issued at submit time over the derived one", () => {
    const record = toPortalRecord(submission({ referenceNo: "OSH-040826-0007" }), entry(), {}, {}, NOW);
    expect(record.reference).toBe("OSH-040826-0007");
  });

  it("falls back to the derived reference when the issued one is blank", () => {
    const record = toPortalRecord(submission({ referenceNo: "   " }), entry(), {}, {}, NOW);
    expect(record.reference).toBe("INC-300726-0142");
  });

  it("identifies records by list and item, so a shared reference cannot collide", () => {
    // "Incident Report" and "Injury Record" both derive the acronym IR, so both
    // issue IR-040826-0001 on the same day. The drawer must still open the
    // record that was clicked.
    const a = toPortalRecord(submission({ referenceNo: "IR-040826-0001" }), entry(), {}, {}, NOW);
    const b = toPortalRecord(
      submission({ id: "7", listTitle: "Injury Record", referenceNo: "IR-040826-0001" }),
      entry({ listTitle: "Injury Record", code: "IR" }),
      {},
      {},
      NOW,
    );
    expect(a.reference).toBe(b.reference);
    expect(recordKey(a)).not.toBe(recordKey(b));
  });
});

describe("recordMatchesQuery", () => {
  const row = { reference: "OSH-040826-0007", subject: "Fall from height", formName: "Incident Report" };

  it("matches an empty query", () => {
    expect(recordMatchesQuery(row, "   ")).toBe(true);
  });

  it("matches the reference, subject and form name", () => {
    expect(recordMatchesQuery(row, "040826-0007")).toBe(true);
    expect(recordMatchesQuery(row, "fall from")).toBe(true);
    expect(recordMatchesQuery(row, "incident")).toBe(true);
  });

  it("ignores separators in a reference so a retyped or pasted ID still matches", () => {
    expect(recordMatchesQuery(row, "OSH0408260007")).toBe(true);
    expect(recordMatchesQuery(row, "osh 040826 0007")).toBe(true);
  });

  it("does not match a different reference", () => {
    expect(recordMatchesQuery(row, "040826-0008")).toBe(false);
  });

  it("measures age on the current layer only, not since filing", () => {
    const record = toPortalRecord(
      submission({
        currentLayer: 2,
        layers: [
          { status: "approved", outcome: "approved", email: "nurul@pmw.gov.my", signedAt: "2026-07-30T13:00:00.000Z", rejectionReason: null, signature: null },
        ],
      }),
      entry(),
      {},
      {},
      NOW,
    );

    expect(Math.round(record.hoursSinceFiled)).toBe(6);
    expect(Math.round(record.hoursOnLayer)).toBe(2);
  });

  it("prefers the layer's own SLA over the form default", () => {
    const layers = [layer(1, "nurul@pmw.gov.my", "Safety Officer", 1), layer(2, "faizal@pmw.gov.my", "Ops Manager")];
    const record = toPortalRecord(submission(), entry({ layers, slaDays: 5 }), {}, {}, NOW);
    expect(record.slaDays).toBe(1);
  });

  it("marks a record past SLA and says by how much", () => {
    const record = toPortalRecord(
      submission({ submittedAt: "2026-07-25T15:00:00.000Z" }),
      entry({ layers: [layer(1, "nurul@pmw.gov.my", "Safety Officer", 1)] }),
      {},
      {},
      NOW,
    );

    expect(record.overdue).toBe(true);
    expect(record.status).toBe("Past SLA");
    expect(record.slaNote).toBe("4 d past a 1-day SLA");
  });

  it("does not call a closed record overdue", () => {
    const record = toPortalRecord(
      submission({ submittedAt: "2026-07-01T00:00:00.000Z", formStatus: "Completed" }),
      entry(),
      {},
      {},
      NOW,
    );

    expect(record.overdue).toBe(false);
    expect(record.status).toBe("Approved");
    expect(record.stage).toBe("Complete");
  });

  it("lets a per-submission reassignment override the configured assignee", () => {
    const record = toPortalRecord(
      submission(),
      entry(),
      { "hafiz@pmw.gov.my": "Hafiz Rahman" },
      { "1": "hafiz@pmw.gov.my" },
      NOW,
    );

    expect(record.currentAssigneeEmail).toBe("hafiz@pmw.gov.my");
    expect(record.currentAssignee).toBe("Hafiz Rahman");
    expect(record.currentRole).toBe("Safety Officer");
  });

  it("does not invent an approval layer for a form that declares none", () => {
    const record = toPortalRecord(
      submission({ totalLayers: 0, currentLayer: 0, formStatus: null }),
      entry({ layers: [], chain: [], firstApprover: "" }),
      {},
      {},
      NOW,
    );

    expect(record.hasWorkflow).toBe(false);
    expect(record.totalLayers).toBe(0);
    expect(record.chain).toEqual([]);
    expect(record.status).toBe("Recorded");
    expect(record.stage).toBe("Recorded");
    expect(record.layerLabel).toBe("No approval step");
    expect(record.currentAssigneeEmail).toBe("");
    // Finished on filing, so the board shows it under Done, not In approval.
    expect(record.done).toBe(true);
  });

  it("cannot make a form with no layers overdue, however long ago it was filed", () => {
    const record = toPortalRecord(
      submission({ submittedAt: "2020-01-01T00:00:00.000Z", totalLayers: 0, currentLayer: 0, formStatus: null }),
      entry({ layers: [], chain: [], firstApprover: "" }),
      {},
      {},
      NOW,
    );

    expect(record.overdue).toBe(false);
    expect(record.hasSla).toBe(false);
    expect(record.slaDays).toBe(0);
    // No SLA means no SLA sentence. The screens fall back to `waitNote`, which
    // for a form with no chain is nothing at all — there is no wait.
    expect(record.slaNote).toBe("");
    expect(record.waitNote).toBe("");
  });

  it("never marks a form that declared no SLA as past one", () => {
    const record = toPortalRecord(
      submission({ submittedAt: "2020-01-01T00:00:00.000Z" }),
      entry({ slaDays: 0 }),
      {},
      {},
      NOW,
    );

    expect(record.hasWorkflow).toBe(true);
    expect(record.hasSla).toBe(false);
    expect(record.overdue).toBe(false);
    expect(record.hoursOverdue).toBe(0);
    expect(record.status).toBe("In approval");
    expect(record.slaNote).toBe("");
  });

  it("reports the plain age on a chain with no SLA, rather than nothing", () => {
    const record = toPortalRecord(
      submission({ submittedAt: "2026-07-29T15:00:00.000Z" }),
      entry({ slaDays: 0 }),
      {},
      {},
      NOW,
    );

    expect(record.waitNote).toBe("on this layer 1 d");
  });

  it("keeps the SLA where the form actually set one", () => {
    const record = toPortalRecord(
      submission({ submittedAt: "2026-07-30T09:00:00.000Z" }),
      entry({ slaDays: 3 }),
      {},
      {},
      NOW,
    );

    expect(record.hasSla).toBe(true);
    expect(record.slaDays).toBe(3);
    expect(record.slaNote).toBe("within a 3-day SLA");
    expect(record.waitNote).toBe("within a 3-day SLA");
  });

  it("still reports a closed outcome on a form with no layers", () => {
    const record = toPortalRecord(
      submission({ totalLayers: 0, currentLayer: 0, formStatus: "Cancelled" }),
      entry({ layers: [], chain: [], firstApprover: "" }),
      {},
      {},
      NOW,
    );

    expect(record.status).toBe("Cancelled");
  });

  it("reconstructs the chain a legacy filing was submitted under when its form no longer configures one", () => {
    const record = toPortalRecord(
      submission({
        totalLayers: 2,
        currentLayer: 2,
        layers: [
          { status: "approved", outcome: "approved", email: "nurul@pmw.gov.my", signedAt: "2026-07-30T13:00:00.000Z", rejectionReason: null, signature: null },
          { status: "pending", outcome: undefined, email: "faizal@pmw.gov.my", signedAt: null, rejectionReason: null, signature: null },
        ],
      }),
      entry({ layers: [], chain: [], firstApprover: "" }),
      {},
      {},
      NOW,
    );

    expect(record.hasWorkflow).toBe(true);
    expect(record.totalLayers).toBe(2);
    expect(record.currentAssigneeEmail).toBe("faizal@pmw.gov.my");
  });

  it("names the chain state per step, including whose turn it is", () => {
    const record = toPortalRecord(
      submission({ currentLayer: 2, layers: [{ status: "approved", outcome: "approved", email: "nurul@pmw.gov.my", signedAt: "2026-07-30T13:00:00.000Z", rejectionReason: null, signature: null }] }),
      entry(),
      { "faizal@pmw.gov.my": "Faizal Mokhtar" },
      {},
      NOW,
    );

    expect(record.chain[0].state).toBe("signed");
    expect(record.chain[0].statusText).toBe("Signed");
    expect(record.chain[1].state).toBe("current");
    expect(record.chain[1].statusText).toBe("Awaiting Faizal");
  });
});

describe("queue and dashboard selectors", () => {
  const open = toPortalRecord(submission(), entry(), {}, {}, NOW);
  const overdueRecord = toPortalRecord(
    submission({ id: "9", submittedAt: "2026-07-20T15:00:00.000Z" }),
    entry(),
    {},
    {},
    NOW,
  );
  const severe = toPortalRecord(
    submission({ id: "7", submissionData: { Severity: "Major · LTI" } }),
    entry(),
    {},
    {},
    NOW,
  );

  it("puts only the current assignee's items in their queue", () => {
    expect(queueFor([open, overdueRecord], "nurul@pmw.gov.my")).toHaveLength(2);
    expect(queueFor([open, overdueRecord], "faizal@pmw.gov.my")).toHaveLength(0);
  });

  it("never queues a form with no approval step", () => {
    const recorded = toPortalRecord(
      submission({ id: "12", totalLayers: 0, currentLayer: 0, formStatus: null }),
      entry({ layers: [], chain: [], firstApprover: "" }),
      {},
      {},
      NOW,
    );

    expect(queueFor([recorded], "nurul@pmw.gov.my")).toHaveLength(0);
    expect(stuckRecords([recorded])).toHaveLength(0);
    expect(bottlenecks([recorded])).toHaveLength(0);
  });

  it("surfaces high-severity filings from the last 24 hours", () => {
    expect(severeRecords([open, severe]).map((record) => record.itemId)).toEqual(["7"]);
  });

  it("sorts stuck approvals oldest first", () => {
    expect(stuckRecords([open, overdueRecord]).map((record) => record.itemId)).toEqual(["9"]);
  });

  it("ranks approvers by their longest wait and scales the bar against it", () => {
    const rows = bottlenecks([open, overdueRecord, severe]);
    expect(rows).toHaveLength(1);
    expect(rows[0].open).toBe(3);
    expect(rows[0].breached).toBe(1);
    expect(rows[0].barPercent).toBe(100);
  });
});

describe("queueVoice", () => {
  const evaluationLayer: EvaluationLayerConfig = {
    layerNumber: 1,
    type: "evaluation",
    authMode: "365",
    assignee: { type: "user", value: "nurul@pmw.gov.my" },
    surveyElements: [],
    roleLabel: "Clinic Assessor",
  };

  const approvalItem = toPortalRecord(submission(), entry(), {}, {}, NOW);
  const evaluationItem = toPortalRecord(
    submission({ id: "21", listTitle: "Health Screening", totalLayers: 1 }),
    entry({ listTitle: "Health Screening", code: "HS", name: "Health Screening", layers: [evaluationLayer] }),
    {},
    {},
    NOW,
  );

  it("reads the demand off the layer that is waiting, not off the account's role", () => {
    expect(currentLayerType(approvalItem)).toBe("approval");
    expect(currentLayerType(evaluationItem)).toBe("evaluation");
    expect(queueVoice([approvalItem]).title).toBe("Awaiting your approval");
    expect(queueVoice([evaluationItem]).title).toBe("Awaiting your evaluation");
  });

  it("names both where one person holds both kinds of layer", () => {
    expect(queueVoice([approvalItem, evaluationItem]).title).toBe("Awaiting your approval or evaluation");
  });

  it("falls back to what the account is named on when the queue is empty", () => {
    expect(queueVoice([]).title).toBe("Awaiting your approval");
    expect(queueVoice([], "evaluation").title).toBe("Awaiting your evaluation");
  });

  it("gives an evaluation row its own verb", () => {
    expect(layerActionLabel(approvalItem)).toBe("Review");
    expect(layerActionLabel(evaluationItem)).toBe("Evaluate");
  });

  it("asks nothing of a settled record", () => {
    const settled = toPortalRecord(submission({ formStatus: "Approved" }), entry(), {}, {}, NOW);
    expect(currentLayerType(settled)).toBeNull();
    // A settled record must not drag the panel title back to "approval" — the
    // fallback is what speaks when nothing is actually waiting.
    expect(queueVoice([settled], "evaluation").title).toBe("Awaiting your evaluation");
  });
});

describe("filedBetween", () => {
  // 2026-11-30 23:30 MYT, 2026-12-01 00:10 MYT, 2026-12-02 23:59 MYT.
  const lateNov30 = { filedAt: new Date("2026-11-30T15:30:00Z") };
  const earlyDec1 = { filedAt: new Date("2026-11-30T16:10:00Z") };
  const lateDec2 = { filedAt: new Date("2026-12-02T15:59:00Z") };

  it("includes both end days on the Malaysian calendar", () => {
    expect(filedBetween(lateNov30, "2026-12-01", "2026-12-02")).toBe(false);
    expect(filedBetween(earlyDec1, "2026-12-01", "2026-12-02")).toBe(true);
    expect(filedBetween(lateDec2, "2026-12-01", "2026-12-02")).toBe(true);
    expect(filedBetween(earlyDec1, "2026-12-01", "2026-12-01")).toBe(true);
  });

  it("leaves a blank end open", () => {
    expect(filedBetween(lateNov30, "", "2026-11-30")).toBe(true);
    expect(filedBetween(lateNov30, "2026-12-01", "")).toBe(false);
    expect(filedBetween(lateDec2, "2026-12-01", "")).toBe(true);
    expect(filedBetween({ filedAt: null }, "", "")).toBe(true);
    expect(filedBetween({ filedAt: null }, "2026-12-01", "")).toBe(false);
  });

  it("reads a reversed range the right way round", () => {
    expect(filedBetween(earlyDec1, "2026-12-02", "2026-12-01")).toBe(true);
    expect(filedBetween(lateNov30, "2026-12-02", "2026-12-01")).toBe(false);
  });
});

describe("toPortalRecord — permit validity", () => {
  const validityRule = { startField: "arrival", daysField: "days", bufferDays: 3 };
  const data = { arrival: "2026-07-20T00:00:00Z", days: "1" };

  it("marks a permit still waiting past start + days + buffer as Expired", () => {
    const record = toPortalRecord(submission({ submissionData: data }), entry({ validityRule }), {}, {}, NOW);
    expect(record.status).toBe("Expired");
    expect(record.expired).toBe(true);
    expect(record.expiresAt?.toISOString()).toBe("2026-07-24T00:00:00.000Z");
    expect(record.currentAssigneeEmail).toBe("");
  });

  it("keeps a permit within its validity In approval, with its expiry date", () => {
    const record = toPortalRecord(
      submission({ submissionData: { arrival: "2026-07-29T00:00:00Z", days: "1" } }),
      entry({ validityRule, slaDays: 0 }),
      {},
      {},
      NOW,
    );
    expect(record.status).toBe("In approval");
    expect(record.expired).toBe(false);
  });

  it("never expires a permit that is already approved", () => {
    const record = toPortalRecord(submission({ submissionData: data, formStatus: "Completed" }), entry({ validityRule }), {}, {}, NOW);
    expect(record.status).toBe("Approved");
    expect(record.expired).toBe(false);
  });
});
