import { describe, expect, it } from "vitest";

import { parseForm } from "../native/schema";
import { findPermitTermFields, findValidTillField, permitEndFrom, permitEndFromRecord } from "./permitTerm";
import { toMalaysiaDateTimeLocal } from "../../api/_utils/permitValidity";

const ptw = parseForm({
  pages: [{
    elements: [
      { type: "text", name: "estimatedDateTimeOfArrival", title: "Estimated Date Time of Arrival", inputType: "datetime-local" },
      { type: "text", name: "noOfWorker", title: "No of Worker", inputType: "number" },
      { type: "text", name: "noOfDays", title: "No of Days", inputType: "number" },
    ],
  }],
});

const layer1 = parseForm({
  pages: [{
    elements: [
      { type: "text", name: "PTW_VALID_FROM", title: "PTW VALID FROM", inputType: "datetime-local" },
      { type: "text", name: "PTW_VALID_TILL", title: "PTW VALID TILL", inputType: "datetime-local" },
      { type: "comment", name: "Remarks_Comments", title: "Remarks or Comments" },
    ],
  }],
});

describe("findPermitTermFields", () => {
  it("finds arrival and No of Days, not No of Worker", () => {
    expect(findPermitTermFields(ptw.questions)).toEqual({ start: "estimatedDateTimeOfArrival", days: "noOfDays" });
  });

  it("falls back to titles when the names differ", () => {
    const renamed = parseForm({
      pages: [{
        elements: [
          { type: "text", name: "q1", title: "Estimated Date Time of Arrival", inputType: "datetime-local" },
          { type: "text", name: "q2", title: "No. of Days", inputType: "number" },
        ],
      }],
    });
    expect(findPermitTermFields(renamed.questions)).toEqual({ start: "q1", days: "q2" });
  });

  it("is null on a form without them", () => {
    expect(findPermitTermFields(layer1.questions)).toBeNull();
  });
});

describe("permitEndFrom", () => {
  it("works the end out from live answers", () => {
    const fields = findPermitTermFields(ptw.questions);
    const end = permitEndFrom(fields, { estimatedDateTimeOfArrival: "2026-12-04T06:28", noOfDays: "2" });
    expect(end && toMalaysiaDateTimeLocal(end)).toBe("2026-12-06T06:28");
  });
});

describe("findValidTillField", () => {
  it("picks PTW VALID TILL, not VALID FROM", () => {
    expect(findValidTillField(layer1.questions)?.name).toBe("PTW_VALID_TILL");
  });
});

describe("permitEndFromRecord", () => {
  it("reads a stored submission", () => {
    const term = permitEndFromRecord({ Id: 7, estimatedDateTimeOfArrival: "2026-12-03T22:28:00Z", noOfDays: 1 });
    expect(term && toMalaysiaDateTimeLocal(term.end)).toBe("2026-12-05T06:28");
    expect(term?.days).toBe(1);
  });

  it("is null without both answers", () => {
    expect(permitEndFromRecord({ estimatedDateTimeOfArrival: "2026-12-03T22:28:00Z" })).toBeNull();
  });
});
