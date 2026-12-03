import { useMemo } from "react";
import lockedSvg from "../../assets/stickers/locked.svg?raw";

/*
 * The "locked" sticker: two construction workers in hard hats beside traffic
 * cones, brought to life. Each worker tips their hard hat in turn and the
 * cone stripes blink like warning lights. Corporate Memphis art from unDraw
 * ("Construction workers", https://undraw.co, free for commercial use, no
 * credit needed), recoloured to the OSHES blue #1F5FD0; the motion is SVG
 * animation added to that file here, so the picture stays one asset.
 *
 * Anyone who asked their system for less motion gets the still picture.
 */

const tip = (begin: number) =>
  `<animateTransform attributeName="transform" type="translate" values="0 0;0 -6;0 0;0 0" keyTimes="0;0.08;0.16;1" dur="3.6s" begin="${begin}s" repeatCount="indefinite"/>`;

const blink = (begin: number) =>
  `<animate attributeName="opacity" values="1;0.2;1" dur="1.2s" begin="${begin}s" repeatCount="indefinite"/>`;

function replaceOnce(source: string, find: string, replacement: string): string {
  const at = source.indexOf(find);
  // The art changed shape: show it still rather than half-animated.
  if (at < 0) throw new Error(`locked.svg no longer contains ${find.slice(0, 30)}`);
  return source.slice(0, at) + replacement + source.slice(at + find.length);
}

/** Wrap the one element that starts with `start` in a group carrying `animation`. */
function wrap(source: string, start: string, animation: string): string {
  const at = source.indexOf(start);
  if (at < 0) throw new Error(`locked.svg no longer contains ${start.slice(0, 30)}`);
  const end = source.indexOf("/>", at) + 2;
  return source.slice(0, at) + `<g>${animation}${source.slice(at, end)}</g>` + source.slice(end);
}

const HAT_ONE = '<path d="M178.865,563';
const HAT_TWO = '<path d="M265.167,572.959';
const STRIPES = ['<path d="M214.631,423.392', '<path d="M233.286,428.392', '<path d="M220.157,449.526', '<path d="M244.1,455.956'];

export function animateLockedSvg(svg: string): string {
  let out = replaceOnce(svg, /width="[\d.]+" height="[\d.]+"/.exec(svg)?.[0] ?? "\u0000", 'width="100%" height="100%"');
  out = wrap(out, HAT_ONE, tip(0));
  out = wrap(out, HAT_TWO, tip(1.8));
  STRIPES.forEach((stripe, i) => {
    out = wrap(out, stripe, blink(i < 2 ? 0 : 0.6));
  });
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
