/**
 * Inline SVG icon builder and the pen icon on its own, so the idle loader (`lazy-core.ts`) does not bundle the
 * overlay's other icons. Built with `createElementNS`, not parsed from a string, so Trusted Types does not block it.
 */

import { attrs } from "./dom";

export type IconPart = Record<string, string>;

export const path = (d: string): IconPart => ({ tag: "path", d });

export const PEN_PARTS: IconPart[] = [
  path("M4 16l.8-3.6L13.6 3.6a1.5 1.5 0 0 1 2.1 0l.7.7a1.5 1.5 0 0 1 0 2.1L7.6 15.2z"),
  path("M12 5.2l2.8 2.8"),
];

const NS = "http://www.w3.org/2000/svg";

/** Build an icon element from its parts (a fresh one each call). `size` is the drawn height in px (20 by default). */
export function buildIcon(parts: readonly IconPart[], size = 20, half = false): SVGElement {
  const svg = attrs(document.createElementNS(NS, "svg"), {
    viewBox: half ? "0 0 10 20" : "0 0 20 20",
    width: String(half ? size / 2 : size),
    height: String(size),
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "1.75",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
    focusable: "false",
  });
  svg.append(...parts.map(({ tag, ...rest }) => attrs(document.createElementNS(NS, tag as string), rest)));
  return svg;
}

/** The pen icon alone, for the idle button. */
export const penIcon = (size = 20): SVGElement => buildIcon(PEN_PARTS, size);
