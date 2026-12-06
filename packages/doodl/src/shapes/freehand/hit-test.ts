/**
 * Freehand hit testing
 */

import type { Point } from "../../types";
import { DEFAULT_STROKE_TOLERANCE } from "../common/utils/geometry";
import { hitTestPolygon } from "../polygon/hit-test";
import { freehandOutline } from "./outline";
import type { FreehandPathMode } from "./types";

/**
 * Test if a point is on a freehand path stroke, along the curve the renderer
 * draws (`pathMode` as on the shape; omitted is smooth)
 */
export function hitTestFreehandStroke(
  point: Point,
  path: Point[],
  closed: boolean,
  strokeWidth: number = 2,
  tolerance: number = DEFAULT_STROKE_TOLERANCE,
  pathMode?: FreehandPathMode
): boolean {
  if (path.length < 2) return false;

  const reach = strokeWidth / 2 + tolerance;

  // The curve stays inside the box of its vertices, so a point out of it by
  // more than the reach is a miss; this is most calls, one per pointer move.
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < path.length; i++) {
    const p = path[i]!;
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  if (
    point.x < minX - reach ||
    point.x > maxX + reach ||
    point.y < minY - reach ||
    point.y > maxY + reach
  ) {
    return false;
  }

  const outline = freehandOutline({ points: path, closed, pathMode });
  const reachSquared = reach * reach;
  let x0 = outline[0]!;
  let y0 = outline[1]!;
  for (let i = 2; i < outline.length; i += 2) {
    const x1 = outline[i]!;
    const y1 = outline[i + 1]!;
    if (distanceSquaredToSegment(point, x0, y0, x1, y1) <= reachSquared) {
      return true;
    }
    x0 = x1;
    y0 = y1;
  }

  return false;
}

/** The squared distance from a point to the segment (x0, y0)–(x1, y1) */
function distanceSquaredToSegment(
  point: Point,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const lengthSquared = dx * dx + dy * dy;
  let t = 0;
  if (lengthSquared > 0) {
    t = ((point.x - x0) * dx + (point.y - y0) * dy) / lengthSquared;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
  }
  const ex = point.x - (x0 + t * dx);
  const ey = point.y - (y0 + t * dy);
  return ex * ex + ey * ey;
}

/**
 * Test if a point is inside a closed freehand path
 * (Uses polygon hit test for closed paths)
 */
export function hitTestFreehandFill(point: Point, path: Point[]): boolean {
  return hitTestPolygon(point, path);
}
