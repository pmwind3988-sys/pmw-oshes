import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import Mascot, { type MascotMood } from "./Mascot";

const MOODS: MascotMood[] = [
  "hello",
  "loading",
  "success",
  "error",
  "expired",
  "locked",
  "switch",
  "notfound",
  "closed",
  "empty",
  "delete",
];

/**
 * The sticker is decoration beside a message, so screen readers must skip it,
 * and it has to keep the size the caller asks for.
 */
describe("Mascot", () => {
  it("renders the expired sticker as a hidden, animated picture at the standard size", () => {
    const markup = renderToStaticMarkup(<Mascot mood="expired" />);

    expect(markup).toContain('aria-hidden="true"');
    expect(markup).toContain("width:220px");
    expect(markup).toContain("<animateTransform");
  });

  it.each(MOODS.filter((mood) => mood !== "expired" && mood !== "locked"))("renders the %s sticker as one hidden image at the standard size, with no border", (mood) => {
    const markup = renderToStaticMarkup(<Mascot mood={mood} />);

    expect(markup.match(/<img/g)).toHaveLength(1);
    expect(markup).toContain('alt=""');
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).toContain('width="220"');
    expect(markup).toContain('height="220"');
    expect(markup).toContain("outline:none");
  });

  it("passes the class name through to the image", () => {
    const markup = renderToStaticMarkup(<Mascot mood="empty" className="hero-art" />);

    expect(markup).toContain('class="hero-art"');
  });

  it("shows a different sticker for each mood", () => {
    const markups = MOODS.map((mood) => renderToStaticMarkup(<Mascot mood={mood} />));

    expect(new Set(markups).size).toBe(MOODS.length);
  });
});
