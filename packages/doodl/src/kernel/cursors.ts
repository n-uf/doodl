/**
 * The drawings of the tool cursors. One family: a dark line of one weight with a light halo, so it reads
 * on white, on black and on a picture, and the tool's own shape filled with the ink. The straight lines
 * run through the middle of a pixel, so they are sharp at a device pixel ratio of 1 too, and the hotspot
 * is the pixel the lines cross in.
 */
import type { CursorDescriptor, CursorName } from "../contracts";

/** The ink of a cursor that is given no colour: the blue of a selection's frame. */
const INK = "#3b82f6";

/**
 * The colour goes into markup, and it may come from a saved file or from another person: only what a CSS
 * colour is written with is taken, so that no quote ends the attribute, and no `url()`, which would fetch
 * something. (A word that names no colour is taken: the shape is then empty, in its outline.)
 */
const safeColor = (color: string | undefined): string | undefined =>
  color && /^[\w#%.,()/\s+-]+$/.test(color) && !/url/i.test(color) ? color : undefined;

/** `shape` is path data filled with the ink, `ring` path data that is not filled. */
const draw = (color: string | undefined, shape: string, ring = ""): string =>
  `<g fill="none" stroke="#111" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="${shape + ring}" stroke="#fff" stroke-width="3.8"/><path d="${ring}"/><path d="${shape}" fill="${safeColor(color) ?? INK}"/></g>`;

/** A fine cross: a corner starts at its middle. */
const CROSS = "M8.5 2.5v12M2.5 8.5h12";
/** A thin text beam, so that words can be aimed at. */
const BEAM = "M2.5 9.5h4M4.5 9.5v12M2.5 21.5h4";
const MARKER = "M8.5 14l1.8-2.5V9l5-6.5 4.2 3.6-5 6.5-2.5.7-1.5 1.4zM10.3 9l4.2 3.6";
/** Around the point where the ink starts or is wiped, which stays clear. */
const RING = "M2 19a3 3 0 1 0 6 0a3 3 0 1 0-6 0";

// Each is a constant of its own, which its tool holds: a bundle has the drawings of the tools that are in it, and no
// others. (Plain objects, not made by a call: also a bundler that is told of no pure calls sees that one is not used.)
export const SELECT_CURSOR: CursorDescriptor = {
  viewBox: 24,
  hotspot: [3, 3],
  fallback: "default",
  svg: (color) => draw(color, "M3.5 3.5L19 11l-6 2 4 6.5-3 2-4-6.5-5 5z"),
};
export const RECT_CURSOR: CursorDescriptor = {
  viewBox: 24,
  hotspot: [8, 8],
  fallback: "crosshair",
  svg: (color) => draw(color, CROSS + "M14.5 15.5h7v6h-7z"),
};
export const ELLIPSE_CURSOR: CursorDescriptor = {
  viewBox: 24,
  hotspot: [8, 8],
  fallback: "crosshair",
  svg: (color) => draw(color, CROSS + "M14.2 18.5a3.8 3 0 1 0 7.6 0a3.8 3 0 1 0-7.6 0z"),
};
export const LINE_CURSOR: CursorDescriptor = {
  viewBox: 24,
  hotspot: [8, 8],
  fallback: "crosshair",
  svg: (color) => draw(color, CROSS + "M14 19.7l6.2-5.7 2 2.2-6.2 5.7z"),
};
export const ARROW_CURSOR: CursorDescriptor = {
  viewBox: 24,
  hotspot: [8, 8],
  fallback: "crosshair",
  svg: (color) => draw(color, CROSS + "M22 14.5l-1 5-1.4-1.4-3.6 3.6-1.7-1.7 3.6-3.6-1.4-1.4z"),
};
export const FREEHAND_CURSOR: CursorDescriptor = {
  viewBox: 24,
  hotspot: [5, 19],
  fallback: "crosshair",
  svg: (color) => draw(color, "M8 16l.8-3.7L17 4a2.1 2.1 0 0 1 3 3l-8.3 8.2zM14.8 6.2l3 3", RING),
};
export const HIGHLIGHTER_CURSOR: CursorDescriptor = {
  viewBox: 24,
  hotspot: [4, 15],
  fallback: "crosshair",
  svg: (color) => draw(color, BEAM + MARKER),
};
export const POLYGON_CURSOR: CursorDescriptor = {
  viewBox: 24,
  hotspot: [8, 8],
  fallback: "crosshair",
  svg: (color) => draw(color, CROSS + "M18 14.5l4 3-1.5 4.5h-5l-1.5-4.5z"),
};
export const TEXT_CURSOR: CursorDescriptor = {
  viewBox: 24,
  hotspot: [4, 15],
  fallback: "text",
  svg: (color) => draw(color, BEAM + "M10.5 13.5H21v3h-3.7V22h-3.1v-5.5h-3.7z"),
};
export const ERASER_CURSOR: CursorDescriptor = {
  viewBox: 24,
  hotspot: [5, 19],
  fallback: "crosshair",
  svg: (color) => draw(color, "M8.5 14.5V12l7-8.5 5 4-7 8.5H10zM11 9l5 4", RING),
};
export const TEXT_MARKUP_CURSOR: CursorDescriptor = {
  viewBox: 24,
  hotspot: [4, 15],
  fallback: "text",
  svg: (color) => draw(color, BEAM + MARKER),
};
export const TEXT_ERASE_CURSOR: CursorDescriptor = {
  viewBox: 24,
  hotspot: [4, 15],
  fallback: "text",
  svg: (color) => draw(color, BEAM + "M8.5 12.5v-2l6.1-7.7 4.7 3.6-6.1 7.6h-2.9zM11 7.3l4.7 3.6"),
};

/** The cursors of the built-in tools. */
export const CURSORS: Readonly<Record<CursorName, CursorDescriptor>> = {
  select: SELECT_CURSOR,
  rect: RECT_CURSOR,
  ellipse: ELLIPSE_CURSOR,
  line: LINE_CURSOR,
  arrow: ARROW_CURSOR,
  freehand: FREEHAND_CURSOR,
  highlighter: HIGHLIGHTER_CURSOR,
  polygon: POLYGON_CURSOR,
  text: TEXT_CURSOR,
  eraser: ERASER_CURSOR,
  "text-markup": TEXT_MARKUP_CURSOR,
  "text-erase": TEXT_ERASE_CURSOR,
};

/** A CSS `cursor` value of a drawing. The colour can come from a saved file: only what a CSS colour is written with is taken. */
export function cursorToCss(cursor: CursorDescriptor, color?: string): string {
  const [x, y] = cursor.hotspot;
  // (encoded whole: Safari and Firefox want no `<`, `>` or `#` in a `url()`)
  const svg = encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${cursor.svg(safeColor(color))}</svg>`
  );
  return `url("data:image/svg+xml,${svg}") ${x} ${y}, ${cursor.fallback ?? "default"}`;
}
