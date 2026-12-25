/**
 * What scrolls on a page, and what holds an anchor in place: the placement mode of a note, and the scroller the wheel
 * goes to in draw mode.
 *
 * A scroller is an element with `overflow: auto` or `scroll`. `html` and `body` never count: their scrolling is the
 * page's own (a body with `overflow: auto` hands it to the viewport).
 */

import type { Note, NoteTarget, PlacementMode } from "./notes";

/**
 * A note's target as `resolveTargets` wants it. A `fixed` note records its anchor's box in viewport px, and resolving
 * compares document px (the distance of a quote to the box): the box is moved by the page's scroll, here, now.
 */
export function resolvable({ mode, target }: Pick<Note, "mode" | "target">): NoteTarget {
  return mode === "fixed" ? { ...target, box: { ...target.box, x: target.box.x + window.scrollX, y: target.box.y + window.scrollY } } : target;
}

const SCROLLS = /auto|scroll/;

/** Can a user scroll along an axis whose `overflow` is this? (`hidden` can be scrolled by a script only.) */
export const scrolls = (overflow: string): boolean => SCROLLS.test(overflow);

/** Is a press on the scrollbar of the element it is on (the page's, for the page itself)? Beyond its client box, on the side the bars are. */
export function isOnScrollbar({ target, clientX, clientY, offsetX, offsetY }: MouseEvent): boolean {
  if (!(target instanceof Element)) return false;
  const page = document.documentElement;
  if (target === page || target === document.body) return clientX >= page.clientWidth || clientY >= page.clientHeight;
  // The press in the element's own px (a scaled or rotated element too), from its padding edge. A bar is there when the
  // element's size, less its borders, is more than its client box (a press on a border is not on a bar).
  const box = target as HTMLElement;
  // (An inline element, a link or a span, has no client box but a real offset size: it has no bar.)
  if (!box.clientWidth || !box.clientHeight) return false;
  const vertical = box.offsetWidth - 2 * box.clientLeft - box.clientWidth > 0;
  const horizontal = box.offsetHeight - 2 * box.clientTop - box.clientHeight > 0;
  return (vertical && offsetX >= box.clientWidth) || (horizontal && offsetY >= box.clientHeight);
}

/** What holds an anchor: its placement mode, and the scrollers around it (they move and clip it). */
export interface Pin {
  mode: PlacementMode;
  /** The scrollers the anchor sits in, innermost first, up to a fixed ancestor. */
  scrollers: Element[];
  /** Sticky and not fixed: the page's own scroll moves the anchor until it sticks. */
  sticky: boolean;
}

/**
 * The placement mode of a note whose anchor is `anchor`: `fixed` when the anchor or an ancestor is fixed or sticky,
 * else `scroller` when it sits inside a scroller, else `document`. An anchor that is a scroller itself is not "in" it,
 * unless `self` says to count it.
 */
export function pinOf(anchor: Element, self = false): Pin {
  const win = anchor.ownerDocument.defaultView as Window;
  const scrollers: Element[] = [];
  let sticky = false;
  let fixed = false;
  // An element with a grandparent is below `body` (`html` and `body` never count).
  for (let n: Element | null = anchor; n?.parentElement?.parentElement && !fixed; n = n.parentElement) {
    const { overflowX, overflowY, position } = win.getComputedStyle(n);
    if ((n !== anchor || self) && SCROLLS.test(overflowX + overflowY)) scrollers.push(n);
    fixed = position === "fixed";
    sticky ||= position === "sticky";
  }
  return { mode: fixed || sticky ? "fixed" : scrollers.length ? "scroller" : "document", scrollers, sticky: sticky && !fixed };
}

/**
 * The scrollers a point of the viewport is in, innermost first: those of the top-most element there (not the overlay
 * `host`), the element itself included, the way the browser would scroll them.
 */
export function scrollersAt(host: Element, x: number, y: number): Element[] {
  const page = host.ownerDocument;
  // (With nothing there, `body` has no scrollers.)
  return pinOf(page.elementsFromPoint(x, y).find((n) => n !== host) ?? page.body, true).scrollers;
}
