/**
 * Where a note's text goes (the dock's "Show note text"): pure arithmetic, no DOM. All lengths are displayed px in the
 * space of the note's element, whose origin is the mark's top-left corner (the same space the pin's offset is in).
 *
 * The text sits beside its mark by default: to the right of it (8 px off, top edges level), or below it (6 px off,
 * left edges level) when the page has no room on the right. The person's move is an offset from there. The text stays
 * within `LABEL_ZONE` (48 px, the pin's zone) of the mark's box on every side, and, while it is dragged, on screen.
 */

import { clampTo } from "./drag";
import { MAX_LABEL_SCALE, MIN_LABEL_SCALE } from "./notes";

/** The font size and the wrapping width of the text at size factor 1 (px): doodl's own text size and a width that reads as a note. */
export const LABEL_FONT = 16;
export const LABEL_WIDTH = 220;
/** How far the default place is from the mark. */
export const LABEL_GAP_RIGHT = 8;
export const LABEL_GAP_BELOW = 6;
/** How far from the mark's box the text may be dragged (px): the same as the pin's. */
export const LABEL_ZONE = 48;

export interface Spot {
  x: number;
  y: number;
}
export interface Size {
  width: number;
  height: number;
}

/** A size factor kept within what a note may have, to two decimals (what is stored). */
export const keepScale = (scale: number): number => Math.round(clampTo(scale, MIN_LABEL_SCALE, MAX_LABEL_SCALE) * 100) / 100;

/** The wrapping width at a size factor: the width grows with the font, so a resized text keeps its line breaks. */
export const wrapWidth = (scale: number): number => LABEL_WIDTH * scale;

/**
 * The default place of the text (its top-left corner) for a mark of `mark` size: right of it, unless `room` (the space
 * from the mark's left edge to the end of the page, or of the window for a fixed note) cannot hold the text's widest
 * line, and then below it.
 */
export function defaultSpot(mark: Size, scale: number, room: number): Spot {
  return mark.width + LABEL_GAP_RIGHT + wrapWidth(scale) <= room ? { x: mark.width + LABEL_GAP_RIGHT, y: 0 } : { x: 0, y: mark.height + LABEL_GAP_BELOW };
}

/**
 * The place kept from running past the end of the room (the page, the window, or the scroller's visible box: `room` is
 * the space from the mark's left edge to it): a text below its mark that is wider than what is left of the room is
 * moved left until its right edge is at the end, and no further than the zone's left limit. Only the horizontal place
 * changes, and what is stored stays the offset from the default place. `from`: where the text may begin at the earliest
 * (a mark that begins left of a small screen's edge), and no later than the mark ends: one that is out of sight takes its
 * text along.
 */
export function keepRoom(at: Spot, mark: Size, text: Size, room: number, from = -Infinity): Spot {
  const least = Math.max(Math.min(from, mark.width), zone(mark, text).x[0]);
  return { x: Math.max(least, Math.min(at.x, room - text.width)), y: at.y };
}

/** The range of places for the text's top-left corner that keep it within the zone of the mark's box (the two boxes are at most `LABEL_ZONE` apart). */
export function zone(mark: Size, text: Size): { x: [number, number]; y: [number, number] } {
  return {
    x: [-LABEL_ZONE - text.width, mark.width + LABEL_ZONE],
    y: [-LABEL_ZONE - text.height, mark.height + LABEL_ZONE],
  };
}

/**
 * `[lo, hi]` of one axis narrowed to what also keeps the text on screen: inside `from` to `to` (the window, or the part of
 * it a scroller shows) when the mark is at `markAt` in the same space. The zone alone when no place is both (a mark
 * scrolled out of the window).
 */
export function onScreen(range: [number, number], markAt: number, textSize: number, from: number, to: number): [number, number] {
  const lo = Math.max(range[0], from - markAt);
  const hi = Math.min(range[1], to - markAt - textSize);
  return lo <= hi ? [lo, hi] : range;
}

/** A place kept inside the limits of both axes. */
export const keepIn = (at: Spot, limits: { x: [number, number]; y: [number, number] }): Spot => ({
  x: clampTo(at.x, ...limits.x),
  y: clampTo(at.y, ...limits.y),
});

/**
 * The new place and size of a text resized from one corner: the corner opposite the handle stays where it is. `factor`
 * is the change of the size (1 is none), `corner` the handle's side on each axis (0 left or top, 1 right or bottom),
 * `box` the text's box before.
 */
export function resizedFrom(box: Spot & Size, corner: { x: 0 | 1; y: 0 | 1 }, factor: number): Spot {
  const fixed = { x: box.x + (1 - corner.x) * box.width, y: box.y + (1 - corner.y) * box.height };
  return { x: fixed.x - (1 - corner.x) * box.width * factor, y: fixed.y - (1 - corner.y) * box.height * factor };
}

/**
 * The size factor a corner handle dragged by (dx, dy) gives: the text grows as the pointer moves away from the opposite
 * corner along the diagonal (the average of the two axes' change), so the shape of the text does not change.
 */
export function factorFor(box: Size, corner: { x: 0 | 1; y: 0 | 1 }, dx: number, dy: number): number {
  const along = (corner.x ? dx : -dx) / Math.max(box.width, 1) + (corner.y ? dy : -dy) / Math.max(box.height, 1);
  return Math.max(0.05, 1 + along / 2);
}
