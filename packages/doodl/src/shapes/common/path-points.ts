/** The points of an outline and the box around them, which a painter turns its canvas by and a model measures. */
import type { Bounds, OrientedBox, Point } from "../../contracts";
import { toBox, unionBounds } from "../../kernel/geometry";
import type { Trace } from "./metrics";

/** A point of a path. The whole part of `at` counts the pieces before it, the rest is how far it is in its own. */
export interface PathPoint extends Point {
  readonly at: number;
}

/** How far the straight pieces of a curve may be off it, in page units. */
const FLATNESS = 0.05;
const MAX_STEPS = 256;

/**
 * The points of a path, a curve in short straight pieces. With `isHull` a curve has only the points
 * where it goes farthest, and its end: enough for its bounds, and exact.
 */
export function pathPoints(trace: Trace, isHull = false): readonly PathPoint[] {
  const points: PathPoint[] = [];
  let count = 0;
  const add = (x: number, y: number): void => void points.push({ x, y, at: count++ });
  trace({
    moveTo: add,
    lineTo: add,
    quadraticCurveTo(cx, cy, x, y) {
      const from = points.at(-1)!;
      const bendX = from.x - 2 * cx + x;
      const bendY = from.y - 2 * cy + y;
      const mix = (a: number, c: number, b: number, t: number): number => (1 - t) * ((1 - t) * a + 2 * t * c) + t * t * b;
      const put = (tx: number, ty: number): void => void points.push({ x: mix(from.x, cx, x, tx), y: mix(from.y, cy, y, ty), at: count - 1 + tx });
      if (isHull) {
        const inside = (t: number): number => (t > 0 && t < 1 ? t : 0);
        put(inside((from.x - cx) / bendX), inside((from.y - cy) / bendY));
      } else {
        const steps = Math.min(Math.ceil(Math.sqrt(Math.hypot(bendX, bendY) / (4 * FLATNESS))), MAX_STEPS);
        for (let i = 1; i < steps; i++) put(i / steps, i / steps);
      }
      add(x, y);
    },
    ellipse() {},
    closePath() {
      if (points.length) add(points[0]!.x, points[0]!.y);
    },
  });
  return points;
}

export const boundsOf = (points: readonly Point[]): Bounds =>
  unionBounds(points.map(({ x, y }) => ({ x, y, width: 0, height: 0 }))) ?? { x: 0, y: 0, width: 0, height: 0 };

/** The box around points, not turned. */
export const boxAround = (points: readonly Point[]): OrientedBox => toBox(boundsOf(points));
