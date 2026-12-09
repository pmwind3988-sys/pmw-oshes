import { describe, expect, it } from "vitest";
import { submitterCopyAddress } from "./resendLayerEmail";
import type { PortalRecord } from "../types";

// `submitter` is the display name; the address lives in `submitterEmail`.
const record = (layerNumber: number, submitterEmail: string) => ({
  hasWorkflow: true,
  done: false,
  returned: false,
  at: 0,
  chain: [{ layerNumber, type: "evaluation" }],
  layers: [],
  submitter: "Syahid Bin Ahmad",
  submitterEmail,
}) as unknown as PortalRecord;

describe("submitterCopyAddress", () => {
  it("offers the requester's email on layer 2, not their display name", () => {
    expect(submitterCopyAddress(record(2, "syahid@pmw-group.com"))).toBe("syahid@pmw-group.com");
  });

  it("offers nothing on another layer", () => {
    expect(submitterCopyAddress(record(3, "syahid@pmw-group.com"))).toBeNull();
  });

  it("offers nothing for a guest with no address", () => {
    expect(submitterCopyAddress(record(2, ""))).toBeNull();
  });
});
