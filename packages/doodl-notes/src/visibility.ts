/**
 * Can what a note is on be seen in the state the page is in? A section that is closed, a slide that is not its turn and a
 * tab that is not chosen keep their elements in the page, with a place and often a size. Marks drawn there would lie over
 * whatever is shown in that place now, so the layer hides the note and says how many are inside (see `layer.ts`).
 *
 * Hidden is:
 * - inside a `<details>` that is closed (its own `<summary>` is not inside it);
 * - not rendered, `visibility: hidden` or with no opacity, itself or by an ancestor (`checkVisibility`);
 * - cut away by its ancestors (`overflow`, `clip-path`, a wrapper with no height), so that less than a tenth is left.
 *
 * Not hidden is what can be reached by scrolling: what is out of the window, scrolled away in a panel (`overflow: auto` or
 * `scroll`), or skipped by `content-visibility: auto` until it is near the window. (`checkVisibility` is not asked for that
 * last one: the browser knows the place of such an element, and shows it as soon as the page is scrolled there.)
 */

import { scrolls } from "./scroll";

export interface Edges {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** With less than this share of it left, a thing is hidden. */
const MIN_SHARE = 0.1;
/** A panel that is not higher or wider than this (px) shows nothing. */
const CLOSED_SIZE = 4;

const areaOf = ({ left, top, right, bottom }: Edges): number => Math.max(0, right - left) * Math.max(0, bottom - top);
const meet = (a: Edges, b: Edges): Edges => ({
  left: Math.max(a.left, b.left),
  top: Math.max(a.top, b.top),
  right: Math.min(a.right, b.right),
  bottom: Math.min(a.bottom, b.bottom),
});

/** The `<summary>` that stays when a `<details>` is closed. */
export const summaryOf = (details: Element): Element | undefined => [...details.children].find((child) => child.localName === "summary");

const isClosed = (element: Element): boolean => element.localName === "details" && !element.hasAttribute("open");

/** Is the element in a closed `<details>`, and not in its summary? */
function inClosedDetails(element: Element): boolean {
  for (let up = element.parentElement?.closest("details"); up; up = up.parentElement?.closest("details")) {
    if (isClosed(up) && !summaryOf(up)?.contains(element)) return true;
  }
  return false;
}

/** The part of `box` that a `clip-path` leaves: known for `inset()` and for a circle of no size, else all of it. */
function clippedBox(box: Edges, clipPath: string): Edges {
  if (/^(circle|ellipse)\(0(px|%)?[\s)]/.test(clipPath)) return { ...box, right: box.left };
  const sides = /^inset\(([^)]*?)(?:\s+round\b.*)?\)/.exec(clipPath)?.[1]?.trim().split(/\s+/);
  if (!sides) return box;
  const [top = "0", right = top, bottom = top, left = right] = sides;
  const px = (side: string, size: number): number => (side.endsWith("%") ? (parseFloat(side) / 100) * size : parseFloat(side)) || 0;
  const [width, height] = [box.right - box.left, box.bottom - box.top];
  return { left: box.left + px(left, width), top: box.top + px(top, height), right: box.right - px(right, width), bottom: box.bottom - px(bottom, height) };
}

interface Clip {
  element: Element;
  box: Edges;
  /** What it cuts away can be scrolled into it. */
  scrolls: boolean;
}

/**
 * What cuts the element, innermost first: its ancestors below `body` (whose overflow is the window's), and with `self` the
 * element. An element that is positioned out of an ancestor is not cut by it.
 */
export function clipsOf(element: Element, self = false): Clip[] {
  const doc = element.ownerDocument;
  const win = doc.defaultView as Window;
  const clips: Clip[] = [];
  /** How the element, or the ancestor that holds it, is positioned. */
  let position = "";
  for (let at: Element | null = element; at && at !== doc.body && at !== doc.documentElement; at = at.parentElement) {
    const style = win.getComputedStyle(at);
    const { overflowX, overflowY, clipPath, display } = style;
    // (A transform makes an element the one that fixed and absolute ones inside it are placed in.)
    const holds = position === "" || (style.transform || "none") !== "none" || (position === "absolute" && style.position !== "static" && style.position !== "");
    if (!holds) continue;
    if ((at !== element || self) && display !== "inline" && display !== "contents") {
      const cuts = [overflowX, overflowY].map((overflow) => !!overflow && overflow !== "visible") as [boolean, boolean];
      const byPath = !!clipPath && clipPath !== "none";
      if (cuts[0] || cuts[1] || byPath) {
        const { left, top, right, bottom } = at.getBoundingClientRect();
        const box = { left, top, right, bottom };
        const open: Edges = byPath ? clippedBox(box, clipPath) : { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
        const cut: Edges = { left: cuts[0] ? left : -Infinity, top: cuts[1] ? top : -Infinity, right: cuts[0] ? right : Infinity, bottom: cuts[1] ? bottom : Infinity };
        clips.push({ element: at, box: meet(open, cut), scrolls: scrolls(overflowX) || scrolls(overflowY) });
      }
    }
    position = style.position === "fixed" || style.position === "absolute" ? style.position : "";
  }
  return clips;
}

/** The share of `rect` (viewport px) that is left by what cuts it, 0 to 1. */
function shareLeft(rect: Edges, clips: readonly Clip[]): number {
  let [now, whole, least] = [rect, areaOf(rect), 1];
  for (const { box, scrolls } of clips) {
    if (!whole) return 0;
    if (scrolls) {
      // What is scrolled away can be scrolled back: from here on it is the panel that has to be seen.
      // (One that is a few px high is closed, with its borders left.)
      const panel = meet(box, { left: -1e7, top: -1e7, right: 1e7, bottom: 1e7 });
      const open = Math.min(panel.right - panel.left, panel.bottom - panel.top) > CLOSED_SIZE;
      [now, whole] = [panel, open ? areaOf(panel) : 0];
    } else now = meet(now, box);
    least = Math.min(least, whole ? areaOf(now) / whole : 0);
  }
  return whole ? least : 0;
}

/**
 * Is what is on `element` hidden by the state of the page? `rects` (viewport px) are the places to look for it: it is
 * hidden when none of them can be seen. `self`: the element cuts what is on it too.
 */
export function isHidden(element: Element, rects: readonly Edges[] = [element.getBoundingClientRect()], self = false): boolean {
  if (inClosedDetails(element)) return true;
  // (Both the names of the options now, and those of the first browsers that had them.)
  if (element.checkVisibility?.({ opacityProperty: true, visibilityProperty: true, checkOpacity: true, checkVisibilityCSS: true }) === false) return true;
  const clips = clipsOf(element, self);
  return rects.every((rect) => shareLeft(rect, clips) < MIN_SHARE);
}

/**
 * The nearest thing around a hidden element that can be seen: the summary of the section that is closed, or the wrapper
 * whose content is cut away. Undefined when there is none below `body`.
 */
export function visibleAround(element: Element): Element | undefined {
  const { body, documentElement } = element.ownerDocument;
  for (let at: Element | null = element; at && at !== body && at !== documentElement; at = at.parentElement) {
    if (!isHidden(at)) return (isClosed(at) && summaryOf(at)) || at;
  }
  return undefined;
}

/** Is `element` a closed `<details>`, whose own box is there while what it holds is not? */
export const isClosedDetails = isClosed;
