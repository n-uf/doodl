/**
 * The halo of a note's text: a thin outline in the colour of the page behind the text, so the text (in the note's
 * colour) reads over the page's own text. The outline is the CSS in `overlay-css.ts` (a `text-shadow` of `--halo`);
 * this file says what `--halo` is for a note.
 *
 * - The colour is the effective background behind the note's text: the first non-transparent `background-color` on the
 *   way up from the mark's anchor element (that is behind the text: see `haloFor`), then the body's, then the root's;
 *   failing all of them, the page's own canvas: white for a light page, near-black for a dark one (its `color-scheme`).
 * - `backdropColor` and `schemeOf` are pure (a list of computed colours, a `color-scheme` value): `haloFor` reads them
 *   off the page. It is called whenever shown text is laid out (placed) again, never per frame.
 */

export type Scheme = "light" | "dark";
export interface Point {
  x: number;
  y: number;
}

/** The canvas of a light page, and of a dark one (near-black: the browser's own dark canvas is close to it). */
export const LIGHT_CANVAS = "#fff";
export const DARK_CANVAS = "#111";

/** Is this computed colour clear (alpha 0, or `transparent`)? A colour that cannot be read counts as solid. */
export function seesThrough(color: string): boolean {
  const value = color.trim().toLowerCase();
  if (value === "" || value === "transparent") return true;
  // `rgba(0, 0, 0, 0)`, `rgb(0 0 0 / 0)`, `color(srgb 0 0 0 / 0)`, `oklch(0 0 0 / 0%)`.
  const slash = /\/\s*([\d.]+)(%?)\s*\)$/.exec(value);
  if (slash) return Number(slash[1]) === 0;
  const comma = /^rgba?\(([^)]*)\)$/.exec(value);
  if (comma) {
    const parts = comma[1]!.split(",");
    if (parts.length === 4) return Number(parts[3]!.replace("%", "")) === 0;
  }
  return false;
}

/** The page's scheme: its `color-scheme` value says "dark" alone, or says both and the person prefers dark; else light. */
export function schemeOf(colorScheme: string, prefersDark: boolean): Scheme {
  const words = colorScheme.toLowerCase().split(/\s+/);
  if (!words.includes("dark")) return "light";
  return words.includes("light") && !prefersDark ? "light" : "dark";
}

/** The colour behind a mark: the first of `chain` (the computed backgrounds from the anchor up to the root) that is not clear, else the canvas of `scheme`. */
export function backdropColor(chain: readonly string[], scheme: Scheme): string {
  return chain.find((color) => !seesThrough(color)) ?? (scheme === "dark" ? DARK_CANVAS : LIGHT_CANVAS);
}

/** The element above this one, through a shadow root to its host. */
function above(element: Element): Element | null {
  if (element.parentElement) return element.parentElement;
  const root = element.getRootNode();
  return (root as ShadowRoot).host ?? null;
}

/** Does the element's box cover this point (viewport px)? */
function covers(element: Element, at: Point): boolean {
  const r = element.getBoundingClientRect();
  return at.x >= r.left && at.x <= r.right && at.y >= r.top && at.y <= r.bottom;
}

/**
 * The halo colour for a note whose mark is on `anchor` (none: the page's own), for text whose middle is at `at`
 * (viewport px). The anchor and the elements above it count only where they are behind the text: text beside a
 * button is not on the button's colour but on its parent's. The body's and the root's always count, last (the
 * root's background reaches the whole canvas).
 */
export function haloFor(doc: Document, anchor: Element | undefined, at: Point): string {
  const win = doc.defaultView;
  if (!win) return LIGHT_CANVAS;
  const chain: string[] = [];
  for (let element = anchor ?? null; element; element = above(element)) {
    if (element === doc.body || element === doc.documentElement) break;
    chain.push(covers(element, at) ? win.getComputedStyle(element).backgroundColor : "transparent");
  }
  for (const element of [doc.body, doc.documentElement]) if (element) chain.push(win.getComputedStyle(element).backgroundColor);
  const prefersDark = win.matchMedia?.("(prefers-color-scheme: dark)").matches === true;
  return backdropColor(chain, schemeOf(win.getComputedStyle(doc.documentElement).colorScheme, prefersDark));
}
