import { describe, expect, it } from "vitest";
import { applyToolboxRules, isToolboxForm, pickActiveType, type ToolboxType } from "./toolbox";

const type = (over: Partial<ToolboxType>): ToolboxType => ({
  id: "1", name: "Electrical Toolbox", nameMs: "Toolbox Elektrik", active: false, sortOrder: 0, ...over,
});

const good = () => ({
  FullName: "  Ahmad Faiz  ",
  PassportNo: "",
  ICNumber: "920314-08-5521",
  Factory: "f2",
  ToolboxType: "Something the browser made up",
  Signature: "data:image/png;base64,AAAA",
});

describe("isToolboxForm", () => {
  it("matches the title whatever the case", () => {
    expect(isToolboxForm("Toolbox Form")).toBe(true);
    expect(isToolboxForm("toolbox form ")).toBe(true);
    expect(isToolboxForm("Incident Report")).toBe(false);
    expect(isToolboxForm(undefined)).toBe(false);
  });
});

describe("pickActiveType", () => {
  it("returns the active one, lowest sort order first", () => {
    const picked = pickActiveType([type({ id: "a" }), type({ id: "b", active: true, sortOrder: 5 }), type({ id: "c", active: true, sortOrder: 2 })]);
    expect(picked?.id).toBe("c");
  });
  it("returns null when none is active", () => {
    expect(pickActiveType([type({})])).toBeNull();
  });
});

describe("applyToolboxRules", () => {
  it("replaces the toolbox type with the active one and tidies answers", () => {
    const body: Record<string, unknown> = good();
    expect(applyToolboxRules(body, type({ active: true }))).toEqual({ ok: true });
    expect(body.ToolboxType).toBe("Electrical Toolbox");
    expect(body.FullName).toBe("Ahmad Faiz");
    expect(body.Factory).toBe("F2");
  });
  it("refuses when OSHES has not chosen a type", () => {
    expect(applyToolboxRules(good(), null)).toMatchObject({ ok: false, status: 409 });
  });
  it("requires name, a known factory and a signature", () => {
    const active = type({ active: true });
    expect(applyToolboxRules({ ...good(), FullName: " " }, active)).toMatchObject({ ok: false, status: 400 });
    expect(applyToolboxRules({ ...good(), Factory: "F9" }, active)).toMatchObject({ ok: false, status: 400 });
    expect(applyToolboxRules({ ...good(), Signature: "" }, active)).toMatchObject({ ok: false, status: 400 });
  });
});
