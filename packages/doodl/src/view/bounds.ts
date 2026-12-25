/** Keeping a box in an area. (Internal to the view.) */
import type { Bounds, Point } from "../contracts";

/** Rounding, in page units: a box that was moved to the edge is inside. */
const EPSILON = 1e-6;

export const isInside = (box: Bounds, area: Bounds): boolean =>
  box.x >= area.x - EPSILON &&
  box.y >= area.y - EPSILON &&
  box.x + box.width <= area.x + area.width + EPSILON &&
  box.y + box.height <= area.y + area.height + EPSILON;

export const overlaps = (a: Bounds, b: Bounds): boolean =>
  a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;

/** How far to move the stretch `start`…`end` into `min`…`max`. One that is too long is put at `min`, or stays where it covers all. */
const shift = (start: number, end: number, min: number, max: number): number =>
  start < min ? Math.min(min - start, Math.max(max - end, 0)) : end > max ? Math.max(max - end, min - start) : 0;

/** The move that brings a box into an area. */
export const shiftInto = (box: Bounds, area: Bounds): Point => ({
  x: shift(box.x, box.x + box.width, area.x, area.x + area.width),
  y: shift(box.y, box.y + box.height, area.y, area.y + area.height),
});
