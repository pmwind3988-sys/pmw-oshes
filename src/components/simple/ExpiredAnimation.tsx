import { useMemo } from "react";
import expiredSvg from "../../assets/stickers/expired.svg?raw";

/*
 * The "expired" sticker, brought to life: the alarm clock rings, its hands
 * race round, and the figure leaning on it bobs. Same Corporate Memphis art
 * from unDraw (https://undraw.co, free for commercial use) as every other
 * sticker; the motion is SVG <animateTransform> added to that file here, so
 * the picture stays one asset.
 *
 * Anyone who asked their system for less motion gets the still picture.
 */

/** The clock face's centre, in the clock group's own coordinates (its centre pin). */
const CLOCK_CENTRE = "261.371 317.124";

const spin = (seconds: number) =>
  `<animateTransform attributeName="transform" type="rotate" from="0 ${CLOCK_CENTRE}" to="360 ${CLOCK_CENTRE}" dur="${seconds}s" repeatCount="indefinite"/>`;

// A short burst of ringing, then a rest, so it reads as an alarm and not a wobble.
const RING = `<animateTransform attributeName="transform" type="rotate" values="${[0, -7, 7, -7, 7, -4, 0, 0]
  .map((deg) => `${deg} ${CLOCK_CENTRE}`)
  .join(";")}" keyTimes="0;0.05;0.1;0.15;0.2;0.25;0.3;1" dur="2.6s" repeatCount="indefinite"/>`;

const BOB = `<animateTransform attributeName="transform" type="translate" values="0 0;0 -10;0 0" dur="3.2s" calcMode="spline" keySplines="0.45 0 0.55 1;0.45 0 0.55 1" repeatCount="indefinite"/>`;

function replaceOnce(source: string, find: string, replacement: string): string {
  const at = source.indexOf(find);
  // The art changed shape: show it still rather than half-animated.
  if (at < 0) throw new Error(`expired.svg no longer contains ${find.slice(0, 30)}`);
  return source.slice(0, at) + replacement + source.slice(at + find.length);
}

export function animateExpiredSvg(svg: string): string {
  let out = svg.replace(/width="[\d.]+" height="[\d.]+"/, 'width="100%" height="100%"');
  // The clock: ring the whole group.
  out = replaceOnce(out, '<g transform="translate(717.725 224.029)">', `<g transform="translate(717.725 224.029)"><g>${RING}`);
  out = replaceOnce(out, '</g><path d="M458.7', '</g></g><path d="M458.7');
  // Its two hands: the short one slowly, the long one fast.
  out = replaceOnce(out, '<path d="M574.775', `<g>${spin(9)}<path d="M574.775`);
  out = replaceOnce(out, '<path d="M676.944', `</g><g>${spin(2.2)}<path d="M676.944`);
  out = replaceOnce(out, '<circle cx="15.804"', '</g><circle cx="15.804"');
  // The figure: a gentle bob.
  out = replaceOnce(out, '<g transform="translate(1102.232 573.625)">', `<g>${BOB}<g transform="translate(1102.232 573.625)">`);
  out = replaceOnce(out, "</g></g></svg>", "</g></g></g></svg>");
  return out;
}

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

export default function ExpiredAnimation({ size, className }: { size: number; className?: string }) {
  const markup = useMemo(() => {
    const still = expiredSvg.replace(/width="[\d.]+" height="[\d.]+"/, 'width="100%" height="100%"');
    if (prefersReducedMotion()) return still;
    try {
      return animateExpiredSvg(expiredSvg);
    } catch {
      return still;
    }
  }, []);

  return (
    <span
      aria-hidden="true"
      className={className}
      style={{ display: "inline-block", width: size, height: size }}
      // Our own bundled asset, not user content.
      dangerouslySetInnerHTML={{ __html: markup }}
    />
  );
}
