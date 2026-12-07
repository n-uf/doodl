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
  const smooth = shape.pathMode !== "linear";
  let n = 0;
  // Where the current piece starts (a curve starts at the last mid-point)
  let x0 = points[0]!.x;
  let y0 = points[0]!.y;
  buffer[n++] = x0;
  buffer[n++] = y0;
  for (let i = 1; i < points.length; i++) {
    const p = points[i]!;
    if (smooth && i < points.length - 1) {
      const x1 = (p.x + points[i + 1]!.x) / 2;
      const y1 = (p.y + points[i + 1]!.y) / 2;
      for (let k = 1; k <= CURVE_STEPS; k++) {
        const t = k / CURVE_STEPS;
        buffer[n++] = quadraticAt(x0, p.x, x1, t);
        buffer[n++] = quadraticAt(y0, p.y, y1, t);
      }
      x0 = x1;
      y0 = y1;
    } else {
      buffer[n++] = p.x;
      buffer[n++] = p.y;
    }
  }
  if (shape.closed) {
    buffer[n++] = points[0]!.x;
    buffer[n++] = points[0]!.y;
  }
  buffer.length = n;
  return buffer;
}

/** One coordinate of a quadratic curve from `a` to `b` with the control `c`, at t */
function quadraticAt(a: number, c: number, b: number, t: number): number {
  const u = 1 - t;
  return u * u * a + 2 * u * t * c + t * t * b;
}
