/**
 * The curve a freehand path is hit-tested along: the path the renderer draws,
 * flattened into straight pieces.
 */

import type { Point } from "../../types/geometry";

/** Pieces each quadratic curve is cut into */
const CURVE_STEPS = 8;

/** The outline's x, y, x, y … (reused by every call) */
const buffer: number[] = [];

/**
 * The path `renderFreehand` draws, flattened: x, y pairs in a buffer that is
 * overwritten by the next call (so a caller reads it before it calls again).
 * A smooth path is the renderer's quadratic curves, each through a vertex to
 * the mid-point after it, a straight run to the last vertex and, when closed,
 * back to the first; a linear path is its vertices, in order.
 */
export function freehandOutline(shape: {
  points: Point[];
  closed: boolean;
  pathMode?: "smooth" | "linear";
}): number[] {
  const { points } = shape;
  const last = points.length - 1;
  let n = 0;
  buffer[n++] = points[0]!.x;
  buffer[n++] = points[0]!.y;
  if (shape.pathMode === "linear") {
    for (let i = 1; i <= last; i++) {
      buffer[n++] = points[i]!.x;
      buffer[n++] = points[i]!.y;
    }
  } else {
    let x0 = points[0]!.x;
    let y0 = points[0]!.y;
    for (let i = 1; i < last; i++) {
      const c = points[i]!;
      const next = points[i + 1]!;
      const x1 = (c.x + next.x) / 2;
      const y1 = (c.y + next.y) / 2;
      for (let k = 1; k <= CURVE_STEPS; k++) {
        const t = k / CURVE_STEPS;
        const u = 1 - t;
        buffer[n++] = u * u * x0 + 2 * u * t * c.x + t * t * x1;
        buffer[n++] = u * u * y0 + 2 * u * t * c.y + t * t * y1;
      }
      x0 = x1;
      y0 = y1;
    }
    buffer[n++] = points[last]!.x;
    buffer[n++] = points[last]!.y;
  }
  if (shape.closed) {
    buffer[n++] = points[0]!.x;
    buffer[n++] = points[0]!.y;
  }
  buffer.length = n;
  return buffer;
}
