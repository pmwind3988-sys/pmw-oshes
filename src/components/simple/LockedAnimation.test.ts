import { describe, expect, it } from "vitest";
import lockedSvg from "../../assets/stickers/locked.svg?raw";
import { animateLockedSvg } from "./LockedAnimation";

describe("animateLockedSvg", () => {
  it("tips both hard hats and blinks the four cone stripes", () => {
    const out = animateLockedSvg(lockedSvg);
    expect(out.match(/<animateTransform/g)).toHaveLength(2);
    expect(out.match(/<animate attributeName="opacity"/g)).toHaveLength(4);
    expect(out.match(/<g[ >]/g)?.length).toBe(out.match(/<\/g>/g)?.length);
    expect(out).toContain('width="100%" height="100%"');
  });
});
