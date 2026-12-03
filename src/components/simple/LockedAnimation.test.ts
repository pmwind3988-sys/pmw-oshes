import { describe, expect, it } from "vitest";
import lockedSvg from "../../assets/stickers/locked.svg?raw";
import { animateLockedSvg } from "./LockedAnimation";

describe("animateLockedSvg", () => {
  it("adds the padlock rattle and the blinking screen lines to the sticker", () => {
    const out = animateLockedSvg(lockedSvg);
    expect(out.match(/<animateTransform/g)).toHaveLength(2);
    expect(out.match(/<animate attributeName="opacity"/g)).toHaveLength(2);
    expect(out.match(/<g[ >]/g)?.length).toBe(out.match(/<\/g>/g)?.length);
  });
});
