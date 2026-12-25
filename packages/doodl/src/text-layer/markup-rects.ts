import type { Bounds, SubtractRectsOptions } from "../contracts";
import { hullOf, onOneLine, sharedWidth } from "./rects";

const right = (rect: Bounds): number => rect.x + rect.width;

/** Whether two boxes of a line overlap, or are apart by less than a letter's side bearing: a tenth of their height. */
const areJoined = (a: Bounds, b: Bounds): boolean => sharedWidth(a, b) >= -Math.min(a.height, b.height) / 10;

/** Whether a box of one markup would join with a box of the other. */
export const rectsTouch = (a: readonly Bounds[], b: readonly Bounds[]): boolean =>
  a.some((one) => b.some((other) => onOneLine(one, other) && areJoined(one, other)));

/** Joins the boxes that share a line and touch, so a line of text has one. From the top line down, each from left to right. */
export const mergeHighlightRects: (rects: readonly Bounds[]) => readonly Bounds[] = (rects) => {
  const lines: { box: Bounds; rects: Bounds[] }[] = [];
  for (const rect of [...rects].sort((a, b) => a.y - b.y || a.x - b.x)) {
    if (!(rect.width > 0 && rect.height > 0)) continue;
    const line = lines.find(({ box }) => onOneLine(box, rect));
    if (line) {
      line.rects.push(rect);
      line.box = hullOf([line.box, rect]);
    } else lines.push({ box: rect, rects: [rect] });
  }
  return lines.flatMap((line) => {
    const merged: Bounds[] = [];
    for (const rect of line.rects.sort((a, b) => a.x - b.x)) {
      const last = merged[merged.length - 1];
      if (last && areJoined(last, rect)) merged[merged.length - 1] = hullOf([last, rect]);
      else merged.push(rect);
    }
    return merged;
  });
};

/**
 * What is left of `rects` without `erased`, as one list of boxes for each piece: a new piece begins
 * wherever something was taken out, and not at a line's end. A box that is not touched stays the same object.
 */
export const subtractToPieces = (
  rects: readonly Bounds[],
  erased: readonly Bounds[],
  { minWidth = 2 }: SubtractRectsOptions = {}
): readonly (readonly Bounds[])[] => {
  const pieces: Bounds[][] = [];
  let begins = true;
  const keep = (rect: Bounds): void => {
    if (begins) pieces.push([]);
    pieces[pieces.length - 1]!.push(rect);
    begins = false;
  };
  for (const rect of rects) {
    const cuts = erased.filter((cut) => onOneLine(cut, rect) && cut.x < right(rect) && right(cut) > rect.x).sort((a, b) => a.x - b.x);
    if (!cuts.length) {
      keep(rect);
      continue;
    }
    let x = rect.x;
    const keepUpTo = (end: number): void => {
      if (end > x && end - x >= minWidth) keep({ x, y: rect.y, width: end - x, height: rect.height });
    };
    for (const cut of cuts) {
      keepUpTo(cut.x);
      begins = true;
      x = Math.max(x, right(cut));
    }
    keepUpTo(right(rect));
  }
  return pieces;
};

/** What is left of `rects` without `erased`. */
export const subtractHighlightRects: (
  rects: readonly Bounds[],
  erased: readonly Bounds[],
  options?: SubtractRectsOptions
) => readonly Bounds[] = (rects, erased, options) => subtractToPieces(rects, erased, options).flat();
