"use client";

/**
 * Turning a phone, or resizing a window into or out of a phone layout, keeps the place in the document: what stood at
 * the top of the desk stands there again once the text has its new width, or the PDF its new scale. A turn back brings
 * the same place back. It also marks the turn on the studio root (`data-turned`), for the parts that come in anew
 * (studio.css).
 */

import { useLayoutEffect, type RefObject } from "react";
import { HANDHELD_QUERY, PHONE_QUERY } from "./use-media-query";

/** The blocks of the web document a place is told by, and the pages of a PDF. */
const BLOCKS = "#memo .memo-in :is(h1,h2,h3,h4,p,li,pre,td,summary,figcaption,img)";
const PAGES = "#pdf .pcont";
/** How long after a turn a new size of the document still belongs to it (a PDF is fitted anew, page by page). */
const TURN_MS = 1200;
/** The parts that come in anew take this long (studio.css, `data-turned`). */
const ARRIVE_MS = 400;

export interface Span {
  top: number;
  bottom: number;
}

/** A place: how far into a block the line lies, or how many px over it when it lies between two (under the last: less than 0). */
export interface Place {
  index: number;
  part: number;
  gap: number;
}

/**
 * Which of the blocks the line lies in, else the next one under it. The blocks stand in reading order, so each starts no
 * higher than the one before, and few of them have to be measured. One without a height (not drawn) doesn't count.
 */
export function placeAt(count: number, box: (index: number) => Span, line: number): Place | null {
  const drawn = ({ top, bottom }: Span) => bottom > top;
  // the first that starts under the line
  let low = 0;
  let high = count;
  while (low < high) {
    const middle = (low + high) >> 1;
    let at = middle;
    while (at < high && !drawn(box(at))) at++;
    if (at === high) high = middle;
    else if (box(at).top <= line) low = at + 1;
    else high = middle;
  }
  let before = low - 1;
  while (before >= 0 && !drawn(box(before))) before--;
  if (before >= 0) {
    const { top, bottom } = box(before);
    if (bottom > line + 1) return { index: before, part: (line - top) / (bottom - top), gap: 0 };
  }
  let next = low;
  while (next < count && !drawn(box(next))) next++;
  if (next < count) return { index: next, part: 0, gap: box(next).top - line };
  return before >= 0 ? { index: before, part: 1, gap: box(before).bottom - line } : null;
}

/** How far to scroll so that the line lies at that place of the block again. */
export function scrollToPlace(block: Span, { part, gap }: Pick<Place, "part" | "gap">, line: number): number {
  return block.top + part * (block.bottom - block.top) - gap - line;
}

/**
 * What a visitor's scroll begins with: the first of these after a turn ends it. Not a key held down, nor the next move of
 * a finger that is down already: the phone turns in the hand. That finger ends the turn once it has scrolled this far.
 */
const HANDS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
const SCROLLED_PX = 10;

/** Keeps the place of the document in `desk` over the turns of a phone. Returns its end. */
export function keepPlace(root: HTMLElement, desk: HTMLElement): () => void {
  const win = root.ownerDocument.defaultView as Window & typeof globalThis;
  const handheld = win.matchMedia(HANDHELD_QUERY);
  const upright = win.matchMedia(PHONE_QUERY);
  const layout = () => (upright.matches ? "upright" : handheld.matches ? "sideways" : "wide");

  /** Where the document begins to be seen: on an upright phone the PDF bar lies over its top. */
  const line = () => {
    const top = desk.getBoundingClientRect().top;
    const bar = upright.matches ? root.querySelector<HTMLElement>("#pdfbar") : null;
    return bar && bar.offsetParent !== null ? Math.max(top, bar.getBoundingClientRect().bottom) : top;
  };
  let held: { block: Element | null; part: number; gap: number } | null = null;
  const note = () => {
    if (desk.scrollTop <= 0) {
      held = { block: null, part: 0, gap: 0 };
      return;
    }
    const blocks = desk.querySelectorAll(root.dataset.doc === "pdf" ? PAGES : BLOCKS);
    const at = placeAt(blocks.length, (i) => blocks[i]!.getBoundingClientRect(), line());
    held = at && { block: blocks[at.index]!, part: at.part, gap: at.gap };
  };
  const restore = () => {
    if (!held) return;
    if (!held.block) desk.scrollTop = 0;
    else {
      const box = held.block.getBoundingClientRect();
      if (box.height) desk.scrollTop += scrollToPlace(box, held, line()); // (none: another document is open by now)
    }
  };

  /**
   * A turn is told by the window alone: another width or another layout. (Its height alone changes with a phone's address
   * bar and keyboard, in the middle of a scroll.) The browser cuts a scroll place that is too far down for the new size,
   * and may say so with a `scroll` before any observer hears of the size: until the visitor scrolls, or the turn is over,
   * no `scroll` is theirs.
   */
  let seen = { layout: layout(), width: win.innerWidth };
  let turnedAt = -Infinity;
  const turning = () => win.performance.now() - turnedAt < TURN_MS;
  const look = () => {
    const now = { layout: layout(), width: win.innerWidth };
    if (now.layout === seen.layout && now.width === seen.width) return;
    if (now.layout !== "wide" || seen.layout !== "wide") turnedAt = win.performance.now();
    seen = now;
    finger = null;
  };
  /** Where a finger that was down already was first met after the turn. */
  let finger: { x: number; y: number } | null = null;
  const onFinger = (e: TouchEvent) => {
    const [touch, second] = [...e.touches];
    // a browser that scrolls with the finger lets no one prevent its moves; a mark being dragged, and a pinch, it leaves
    if (!turning() || !touch || second || e.cancelable) finger = null;
    else if (!finger) finger = { x: touch.clientX, y: touch.clientY };
    else if (Math.hypot(touch.clientX - finger.x, touch.clientY - finger.y) > SCROLLED_PX) turnedAt = -Infinity;
  };
  const onScroll = () => {
    look();
    if (!turning()) note();
  };
  const onHand = (e: Event) => {
    if (!(e as KeyboardEvent).repeat) turnedAt = -Infinity;
  };
  // after layout and before paint, so the place never jumps
  const sizes = new win.ResizeObserver(() => {
    look();
    if (turning()) restore();
  });
  note();
  win.addEventListener("resize", look);
  desk.addEventListener("scroll", onScroll, { passive: true });
  for (const type of HANDS) win.addEventListener(type, onHand, { capture: true, passive: true });
  win.addEventListener("touchmove", onFinger, { capture: true, passive: true });
  sizes.observe(desk);
  if (desk.firstElementChild) sizes.observe(desk.firstElementChild);

  let kind = layout();
  let arriving: number | undefined;
  const onLayout = () => {
    if (layout() === kind) return;
    kind = layout();
    root.setAttribute("data-turned", "");
    win.clearTimeout(arriving);
    arriving = win.setTimeout(() => root.removeAttribute("data-turned"), ARRIVE_MS);
  };
  for (const query of [upright, handheld]) query.addEventListener("change", onLayout);

  return () => {
    win.clearTimeout(arriving);
    root.removeAttribute("data-turned");
    win.removeEventListener("resize", look);
    desk.removeEventListener("scroll", onScroll);
    for (const type of HANDS) win.removeEventListener(type, onHand, { capture: true });
    win.removeEventListener("touchmove", onFinger, { capture: true });
    sizes.disconnect();
    for (const query of [upright, handheld]) query.removeEventListener("change", onLayout);
  };
}

export function useKeepPlace(rootRef: RefObject<HTMLElement | null>, deskRef: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => (rootRef.current && deskRef.current ? keepPlace(rootRef.current, deskRef.current) : undefined), [rootRef, deskRef]);
}
