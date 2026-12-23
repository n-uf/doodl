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
/** The place is read once a scroll has rested. */
const REST_MS = 120;
/** How long after a turn a new size of the document still belongs to it (a PDF is fitted anew, page by page). */
const TURN_MS = 1200;
/** The parts that come in anew take this long (studio.css, `data-turned`). */
const ARRIVE_MS = 400;

export interface Span {
  top: number;
  bottom: number;
}

/** A place: how far into a block the line lies, or how many px over it when it lies between two. */
export interface Place {
  index: number;
  part: number;
  gap: number;
}

/** Which of the blocks (in reading order) the line lies in, else the first one under it. Blocks without a height don't count. */
export function placeAt(blocks: readonly Span[], line: number): Place | null {
  const index = blocks.findIndex(({ top, bottom }) => bottom - top > 0 && bottom > line + 1);
  if (index === -1) return null;
  const { top, bottom } = blocks[index]!;
  return top <= line ? { index, part: (line - top) / (bottom - top), gap: 0 } : { index, part: 0, gap: top - line };
}

/** How far to scroll so that the line lies at that place of the block again. */
export function scrollToPlace(block: Span, { part, gap }: Pick<Place, "part" | "gap">, line: number): number {
  return block.top + part * (block.bottom - block.top) - gap - line;
}

export function useKeepPlace(rootRef: RefObject<HTMLElement | null>, deskRef: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const root = rootRef.current;
    const desk = deskRef.current;
    const stage = desk?.firstElementChild;
    if (!root || !desk || !stage) return;
    const handheld = window.matchMedia(HANDHELD_QUERY);
    const upright = window.matchMedia(PHONE_QUERY);
    const layout = () => (upright.matches ? "upright" : handheld.matches ? "sideways" : "wide");

    let held: { block: Element | null; part: number; gap: number } | null = null;
    /** The scroll place set here last: a scroll event that finds it there is no one's scrolling. */
    let own = -1;
    let resting: ReturnType<typeof setTimeout> | undefined;
    const note = () => {
      own = -1;
      if (desk.scrollTop <= 0) {
        held = { block: null, part: 0, gap: 0 };
        return;
      }
      const blocks = [...desk.querySelectorAll(root.dataset.doc === "pdf" ? PAGES : BLOCKS)];
      const at = placeAt(blocks.map((b) => b.getBoundingClientRect()), desk.getBoundingClientRect().top);
      held = at && { block: blocks[at.index]!, part: at.part, gap: at.gap };
    };
    const restore = () => {
      if (!held) return;
      if (!held.block) desk.scrollTop = 0;
      else {
        const box = held.block.getBoundingClientRect();
        if (!box.height) return; // another document is open by now
        desk.scrollTop += scrollToPlace(box, held, desk.getBoundingClientRect().top);
      }
      own = desk.scrollTop;
    };

    let turnedAt = -Infinity;
    const onScroll = () => {
      if (Math.abs(desk.scrollTop - own) < 1) return;
      turnedAt = -Infinity;
      clearTimeout(resting);
      resting = setTimeout(note, REST_MS);
    };
    note();
    desk.addEventListener("scroll", onScroll, { passive: true });

    let width = desk.clientWidth;
    let now = layout();
    // after layout and before paint, so the place never jumps
    const sizes = new ResizeObserver(() => {
      const was = now;
      now = layout();
      const wider = desk.clientWidth !== width;
      width = desk.clientWidth;
      if (wider && (was !== "wide" || now !== "wide")) turnedAt = performance.now();
      if (performance.now() - turnedAt < TURN_MS) restore();
    });
    sizes.observe(desk);
    sizes.observe(stage);

    let kind = layout();
    let arriving: ReturnType<typeof setTimeout> | undefined;
    const onLayout = () => {
      if (layout() === kind) return;
      kind = layout();
      root.setAttribute("data-turned", "");
      clearTimeout(arriving);
      arriving = setTimeout(() => root.removeAttribute("data-turned"), ARRIVE_MS);
    };
    for (const query of [upright, handheld]) query.addEventListener("change", onLayout);

    return () => {
      clearTimeout(resting);
      clearTimeout(arriving);
      root.removeAttribute("data-turned");
      desk.removeEventListener("scroll", onScroll);
      sizes.disconnect();
      for (const query of [upright, handheld]) query.removeEventListener("change", onLayout);
    };
  }, [rootRef, deskRef]);
}
