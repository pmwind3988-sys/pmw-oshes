import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { animateExpiredSvg } from "./ExpiredAnimation";

const svg = readFileSync(new URL("../../assets/stickers/expired.svg", import.meta.url), "utf8");

describe("animateExpiredSvg", () => {
  it("adds the ring, the two hands and the bob to the sticker", () => {
    const out = animateExpiredSvg(svg);
    expect(out.match(/<animateTransform/g)).toHaveLength(4);
  });

  it("keeps the markup balanced", () => {
    const out = animateExpiredSvg(svg);
    const opens = (out.match(/<g[\s>]/g) ?? []).length;
    const closes = (out.match(/<\/g>/g) ?? []).length;
    expect(opens).toBe(closes);
  });
});
