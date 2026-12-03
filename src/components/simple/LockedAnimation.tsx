import { useMemo } from "react";
import lockedSvg from "../../assets/stickers/locked.svg?raw";

/*
 * The "locked" sticker, brought to life: the padlock badge bobs and gives a
 * little rattle, and the lines on the laptop screen blink as if being typed.
 * Same Corporate Memphis art from unDraw (https://undraw.co, free for
 * commercial use) as every other sticker; the motion is SVG animation added
 * to that file here, so the picture stays one asset.
 *
 * Anyone who asked their system for less motion gets the still picture.
 */

/** The padlock badge's centre, in the sticker's own coordinates. */
const BADGE_CENTRE = "707.33457 77.37523";

// Float up and down, slowly.
const BOB = `<animateTransform attributeName="transform" type="translate" values="0 0;0 -12;0 0" dur="3s" calcMode="spline" keySplines="0.45 0 0.55 1;0.45 0 0.55 1" repeatCount="indefinite"/>`;

// A short rattle, then a rest, so it reads as "locked" and not a wobble.
const RATTLE = `<animateTransform attributeName="transform" type="rotate" values="${[0, -10, 10, -8, 8, -4, 0, 0]
  .map((deg) => `${deg} ${BADGE_CENTRE}`)
  .join(";")}" keyTimes="0;0.04;0.08;0.12;0.16;0.2;0.24;1" dur="3s" repeatCount="indefinite"/>`;

const blink = (begin: number) =>
  `<animate attributeName="opacity" values="1;0.25;1" dur="1.8s" begin="${begin}s" repeatCount="indefinite"/>`;

function replaceOnce(source: string, find: string, replacement: string): string {
  const at = source.indexOf(find);
  // The art changed shape: show it still rather than half-animated.
  if (at < 0) throw new Error(`locked.svg no longer contains ${find.slice(0, 30)}`);
  return source.slice(0, at) + replacement + source.slice(at + find.length);
}

const BADGE_START = '<circle cx="707.33457" cy="77.37523"';
const BADGE_END = '<circle cx="707.33457" cy="86.21811" r="4.42144" fill="#fff"/>';
const LINE_ONE = '<path d="M643.203,356.80541';
const LINE_TWO = '<path d="M643.203,380.84186';

export function animateLockedSvg(svg: string): string {
  let out = svg.replace(/width="[\d.]+" height="[\d.]+"/, 'width="100%" height="100%"');
  // The padlock badge: bob the whole badge, rattle it inside that.
  out = replaceOnce(out, BADGE_START, `<g>${BOB}<g>${RATTLE}${BADGE_START}`);
  out = replaceOnce(out, BADGE_END, `${BADGE_END}</g></g>`);
  // The two text lines on screen blink one after the other.
  out = replaceOnce(out, LINE_ONE, `<g>${blink(0)}${LINE_ONE}`);
  out = replaceOnce(out, LINE_TWO, `</g><g>${blink(0.6)}${LINE_TWO}`);
  out = replaceOnce(out, '<path d="M467.022', '</g><path d="M467.022');
  return out;
}

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

export default function LockedAnimation({ size, className }: { size: number; className?: string }) {
  const markup = useMemo(() => {
    const still = lockedSvg.replace(/width="[\d.]+" height="[\d.]+"/, 'width="100%" height="100%"');
    if (prefersReducedMotion()) return still;
    try {
      return animateLockedSvg(lockedSvg);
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
