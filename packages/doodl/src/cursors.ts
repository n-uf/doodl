/**
 * The drawings of the tool cursors: every tool's cursor is made here and nowhere else.
 * `getToolCursor` (tools.ts) puts the colour in use into them. Plain strings: nothing here
 * needs a page, so a server can import it.
 *
 * One family: a dark line of one weight with a light halo, so it reads on white, on black and on
 * a picture, and the tool's own shape filled with the ink. The straight lines run through the
 * middle of a pixel, so they are sharp at a device pixel ratio of 1 as well. The box is 32 px
 * square: a browser drops a larger cursor.
 *
 * Internal: not exported from the package (`getToolCursor` and `TOOL_CONFIGS` are).
 */

/**
 * The ink of the drawings until `getToolCursor` puts the colour in use in its place: the blue of
 * the selection's frame, one step off (it is …f6), so that a host's own image is never recoloured.
 */
export const INK = "%233b82f5";

/**
 * A CSS `cursor`. `at` is the point of the drawing where the pointer is, and the browser's own
 * cursor, for where the image cannot show. `shape` is path data filled with the ink, `lead` the
 * lines before it, `ring` path data that is not filled.
 *
 * The parts are joined in here, not where it is called: a bundler that finds a `+` in the
 * arguments keeps the call, and with it the drawings, for a host that uses no tool at all
 * (`dist-bundle.test.ts`).
 */
const cursor = (at: string, shape: string, lead = "", ring = ""): string =>
  `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='32' height='32' fill='none' stroke='%23111' stroke-width='1.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='${lead + shape + ring}' stroke='%23fff' stroke-width='3.8'/%3E%3Cpath d='${ring}'/%3E%3Cpath d='${lead + shape}' fill='${INK}'/%3E%3C/svg%3E") ${at}`;

/** A fine cross: a corner starts at its middle. */
const CROSS = "M10.5 3.5v14M3.5 10.5h14";
const AT_CROSS = "10 10, crosshair";
/** A thin text beam, so that words can be aimed at. */
const BEAM = "M4.5 14.5h4M6.5 14.5v14M4.5 28.5h4";
const AT_BEAM = "6 21, text";
const MARKER = "M11 21l2.5-3.5V14l7-9 6 5-7 9-3.5 1-2 2zM13.5 14l6 5";

/** Select: an arrow in the blue of the selection's frame. */
export const SELECT_CURSOR = /* @__PURE__ */ cursor(
  "3 3, default",
  "M3.5 3.5L19 11l-6 2 4 6.5-3 2-4-6.5-5 5z"
);
export const RECT_CURSOR = /* @__PURE__ */ cursor(AT_CROSS, "M18.5 19.5h11v9h-11z", CROSS);
export const ELLIPSE_CURSOR = /* @__PURE__ */ cursor(
  AT_CROSS,
  "M18 24a6 4.7 0 1 0 12 0a6 4.7 0 1 0-12 0z",
  CROSS
);
export const POLYGON_CURSOR = /* @__PURE__ */ cursor(AT_CROSS, "M24 18l6 4.5-2.5 7h-7l-2.5-7z", CROSS);
/** Freehand: the ink starts at the middle of the ring, which stays clear. */
export const PEN_CURSOR = /* @__PURE__ */ cursor(
  "8 24, crosshair",
  "M11.5 20.5l1-5L24 4a2.8 2.8 0 0 1 4 4L16.5 19.5zM21 7l4 4",
  "",
  "M4 24a4 4 0 1 0 8 0a4 4 0 1 0-8 0"
);
/** Highlight draws (it falls back to the crosshair), the text marker selects words. */
export const HIGHLIGHT_CURSOR = /* @__PURE__ */ cursor("6 21, crosshair", MARKER, BEAM);
export const TEXT_HIGHLIGHT_CURSOR = /* @__PURE__ */ cursor(AT_BEAM, MARKER, BEAM);
export const TEXT_UNHIGHLIGHT_CURSOR = /* @__PURE__ */ cursor(
  AT_BEAM,
  "M11 20v-3l8.5-10.5 6.5 5L17.5 22h-4zM14.5 12.5l6.5 5",
  BEAM
);
export const TEXT_CURSOR = /* @__PURE__ */ cursor(AT_BEAM, "M13.5 18.5h13V22H22v7.5h-4V22h-4.5z", BEAM);
