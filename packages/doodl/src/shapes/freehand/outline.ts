/**
 * The path of a freehand shape, one source for drawing and for hit testing:
 * `traceFreehand` writes it into a canvas, `freehandOutline` into straight
 * pieces.
 */

import type { Point } from "../../types/geometry";

interface OutlineShape {
  points: Point[];
  closed: boolean;
  pathMode?: "smooth" | "linear";
}

/** The path calls of a canvas that a freehand path is made of */
type PathSink = Pick<
  CanvasRenderingContext2D,
  "moveTo" | "lineTo" | "quadraticCurveTo" | "closePath"
>;

/**
 * Trace a freehand path (two points at least) into `path`. A smooth path is
 * quadratic curves, each through a vertex to the mid-point after it, then a
 * straight run to the last vertex; a linear path is its vertices, in order.
 * A closed one goes back to the first.
 */
export function traceFreehand(path: PathSink, shape: OutlineShape): void {
  const { points } = shape;
  const smooth = shape.pathMode !== "linear";
  path.moveTo(points[0]!.x, points[0]!.y);
  for (let i = 1; i < points.length; i++) {
    const p = points[i]!;
    if (smooth && i < points.length - 1) {
      const next = points[i + 1]!;
      path.quadraticCurveTo(p.x, p.y, (p.x + next.x) / 2, (p.y + next.y) / 2);
    } else {
      path.lineTo(p.x, p.y);
    }
  }
  if (shape.closed) path.closePath();
}

/** How far the straight pieces may be from the curve, in shape units */
const FLATNESS = 0.25;
/** The most pieces one curve is cut into, whatever its size */
const MAX_STEPS = 1024;

/** The outline's x, y, x, y … (reused by every call) */
const buffer: number[] = [];

function addPoint(x: number, y: number): void {
  buffer.push(x, y);
}

/** Collects a traced path as straight pieces */
const flattener: PathSink = {
  moveTo(x, y) {
    buffer.length = 0;
    addPoint(x, y);
  },
  lineTo: addPoint,
  quadraticCurveTo(cx, cy, x, y) {
    const x0 = buffer[buffer.length - 2]!;
    const y0 = buffer[buffer.length - 1]!;
    // n equal steps of t stay within |start - 2 control + end| / (4 n²)
    const bend = Math.hypot(x0 - 2 * cx + x, y0 - 2 * cy + y);
    const steps = Math.min(MAX_STEPS, Math.ceil(Math.sqrt(bend / (4 * FLATNESS))));
    for (let k = 1; k < steps; k++) {
      const t = k / steps;
      addPoint(quadraticAt(x0, cx, x, t), quadraticAt(y0, cy, y, t));
    }
    addPoint(x, y);
  },
  closePath() {
    addPoint(buffer[0]!, buffer[1]!);
  },
};

/**
 * The path `renderFreehand` strokes, flattened: x, y pairs in a buffer that is
 * overwritten by the next call (so a caller reads it before it calls again).
 */
export function freehandOutline(shape: OutlineShape): number[] {
  traceFreehand(flattener, shape);
  return buffer;
}

/** One coordinate of a quadratic curve from `a` to `b` with the control `c`, at t */
function quadraticAt(a: number, c: number, b: number, t: number): number {
  const u = 1 - t;
  return u * u * a + 2 * u * t * c + t * t * b;
}
