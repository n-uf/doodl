/**
 * What scrolls on a page, and what holds an anchor in place: the placement mode of a note, and the scroller the wheel
 * goes to in draw mode.
 *
 * A scroller is an element with `overflow: auto` or `scroll`. `html` and `body` never count: their scrolling is the
 * page's own (a body with `overflow: auto` hands it to the viewport).
 */

import type { PlacementMode } from "./notes";

const SCROLLS = /auto|scroll/;

/** What holds an anchor: its placement mode, and the scrollers around it (they move and clip it). */
export interface Pin {
  mode: PlacementMode;
  /** The scrollers the anchor sits in, innermost first, up to a fixed ancestor. */
  scrollers: Element[];
}

/**
 * The placement mode of a note whose anchor is `anchor`: `fixed` when the anchor or an ancestor is fixed or sticky,
 * else `scroller` when it sits inside a scroller, else `document`. An anchor that is a scroller itself is not "in" it,
 * unless `self` says to count it.
 */
export function pinOf(anchor: Element, self = false): Pin {
  const win = anchor.ownerDocument.defaultView as Window;
  const scrollers: Element[] = [];
  let pinned = false;
  let fixed = false;
  // An element with a grandparent is below `body` (`html` and `body` never count).
  for (let n: Element | null = anchor; n?.parentElement?.parentElement && !fixed; n = n.parentElement) {
    const { overflowX, overflowY, position } = win.getComputedStyle(n);
    if ((n !== anchor || self) && SCROLLS.test(overflowX + overflowY)) scrollers.push(n);
    fixed = position === "fixed";
    pinned ||= fixed || position === "sticky";
  }
  return { mode: pinned ? "fixed" : scrollers.length ? "scroller" : "document", scrollers };
}

/**
 * The scrollers a point of the viewport is in, innermost first: those of the top-most element there (not the overlay
 * `host`), the element itself included, the way the browser would scroll them.
 */
export function scrollersAt(doc: Document, host: Element, x: number, y: number): Element[] {
  // (With nothing there, `body` has no scrollers.)
  return pinOf(doc.elementsFromPoint(x, y).find((n) => n !== host) ?? doc.body, true).scrollers;
}
