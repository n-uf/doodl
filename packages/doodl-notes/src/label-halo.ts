/**
 * The halo of a note's text: a thin outline in the colour of the page behind the text, so the text (in the note's
 * colour) reads over the page's own text. The outline is the CSS in `overlay-css.ts` (a `text-shadow` of `--halo`);
 * this file says what `--halo` is for a note.
 *
 * - The colour is what is behind the text's middle: the elements under that point, top first (`elementsFromPoint`,
 *   without the overlay's own host), each one's `background-color`. A text off screen has no point to hit: it takes
 *   the elements on the way up from the mark's anchor that cover it. The body's and the root's come last.
 * - A colour that is not solid does not stop the walk: the translucent layers are kept down to the first solid
 *   colour (or, failing one, the page's canvas: white for a light page, near-black for a dark one, by its
 *   `color-scheme`, the `<meta name="color-scheme">` tag if the root has none, and the system's preference) and are
 *   blended over it into one opaque colour. The blend is a 1x1 canvas's (`blendOnCanvas`), which reads every notation
 *   the browser computes (`rgb`, `oklch`, `color()`).
 * - A `background-image` (a gradient, a photo) cannot be read as a colour. An element with one counts by its
 *   `background-color` alone: with that clear, the walk goes on to the next solid colour beneath it.
 * - `backdropLayers`, `alphaOf` and `schemeOf` are pure; `haloFor` reads them off the page. The layer's text calls it
 *   when shown text is laid out again, in one batch for all of them (`note-label.ts`), never per frame.
 */

export type Scheme = "light" | "dark";
export interface Point {
  x: number;
  y: number;
}

/** The canvas of a light page, and of a dark one (near-black: the browser's own dark canvas is close to it). */
export const LIGHT_CANVAS = "#fff";
export const DARK_CANVAS = "#111";

/**
 * How much of a computed colour shows: 0 (clear: `transparent`, alpha 0 or `none`) to 1 (solid). A colour that cannot
 * be read counts as solid.
 */
export function alphaOf(color: string): number {
  const value = color.trim().toLowerCase();
  if (value === "" || value === "transparent") return 0;
  const parse = (text: string): number => {
    const t = text.trim();
    if (t === "none") return 0;
    const n = t.endsWith("%") ? Number(t.slice(0, -1)) / 100 : Number(t);
    return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 1;
  };
  // `rgb(0 0 0 / 0)`, `color(srgb 0 0 0 / 0)`, `oklch(0 0 0 / 0%)`, `rgb(0 0 0 / none)`.
  const slash = /\/\s*([^)]*)\)$/.exec(value);
  if (slash) return parse(slash[1]!);
  // `rgba(0, 0, 0, 0)`.
  const comma = /^rgba?\(([^)]*)\)$/.exec(value);
  if (comma) {
    const parts = comma[1]!.split(",");
    if (parts.length === 4) return parse(parts[3]!);
  }
  return 1;
}

/** The page's scheme: its `color-scheme` value (the `<meta>` tag's when the root has none: "normal") says "dark" alone, or says both and the person prefers dark; else light. */
export function schemeOf(colorScheme: string, prefersDark: boolean, meta = ""): Scheme {
  const own = colorScheme.trim().toLowerCase();
  const words = (own === "" || own === "normal" ? meta : own).toLowerCase().split(/\s+/);
  if (!words.includes("dark")) return "light";
  return words.includes("light") && !prefersDark ? "light" : "dark";
}

/**
 * The layers of the colour behind the text, bottom first: the first solid colour of `chain` (the computed backgrounds
 * from the top down; else the canvas of `scheme`, asked only then), then the translucent ones above it. Clear ones
 * are left out. One layer is the colour itself; more are to be blended.
 */
export function backdropLayers(chain: readonly string[], scheme: () => Scheme): string[] {
  const over: string[] = [];
  for (const color of chain) {
    const alpha = alphaOf(color);
    if (alpha === 0) continue;
    if (alpha === 1) return [color, ...over.reverse()];
    over.push(color);
  }
  return [scheme() === "dark" ? DARK_CANVAS : LIGHT_CANVAS, ...over.reverse()];
}

/** The one opaque colour of `layers` (bottom first; the first is solid), blended on a 1x1 canvas; the first one itself where there is no canvas. */
export function blendOnCanvas(doc: Document, layers: readonly string[]): string {
  const ctx = doc.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!ctx) return layers[0]!;
  ctx.canvas.width = ctx.canvas.height = 1;
  ctx.clearRect(0, 0, 1, 1);
  for (const color of layers) {
    // (A colour the canvas cannot read is ignored by it: it would repeat the one before, so it is cleared first.)
    ctx.fillStyle = "rgba(0,0,0,0)";
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
  }
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return `rgb(${r}, ${g}, ${b})`;
}

/** The element above this one: its slot (a slotted element is drawn there), its parent, or a shadow root's host. */
function above(element: Element): Element | null {
  return element.assignedSlot ?? element.parentElement ?? (element.getRootNode() as ShadowRoot).host ?? null;
}

/** Does the element's box cover this point (viewport px)? */
function covers(element: Element, at: Point): boolean {
  const r = element.getBoundingClientRect();
  return at.x >= r.left && at.x <= r.right && at.y >= r.top && at.y <= r.bottom;
}

/**
 * The halo colour for text whose middle is at `at` (viewport px) and whose mark is on `anchor` (none: the page's
 * own); `host` is the overlay's, which is never what is behind the text.
 */
export function haloFor(doc: Document, anchor: Element | undefined, at: Point, host?: Element): string {
  const win = doc.defaultView;
  if (!win) return LIGHT_CANVAS;
  const seen = new Set<Element>();
  const chain: string[] = [];
  const add = (element: Element): void => {
    if (seen.has(element)) return;
    seen.add(element);
    chain.push(win.getComputedStyle(element).backgroundColor);
  };
  // What is there, top first. A point outside the window has none: the anchor and what it sits in, where they cover the text.
  const under = doc.elementsFromPoint(at.x, at.y).filter((element) => element !== host);
  if (under.length > 0) under.forEach(add);
  else for (let element = anchor ?? null; element; element = above(element)) if (covers(element, at)) add(element);
  // (The body's and the root's always count, last: the root's background reaches the whole canvas.)
  for (const element of [doc.body, doc.documentElement]) if (element) add(element);
  const scheme = (): Scheme => {
    const meta = doc.querySelector('meta[name="color-scheme" i]')?.getAttribute("content") ?? "";
    return schemeOf(win.getComputedStyle(doc.documentElement).colorScheme, win.matchMedia?.("(prefers-color-scheme: dark)").matches === true, meta);
  };
  const layers = backdropLayers(chain, scheme);
  return layers.length === 1 ? layers[0]! : blendOnCanvas(doc, layers);
}
