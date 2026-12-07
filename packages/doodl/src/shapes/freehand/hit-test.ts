/**
 * Freehand hit testing
 */

import type { Point } from "../../types";
import {
  DEFAULT_STROKE_TOLERANCE,
  distanceSquaredToSegment,
} from "../common/utils/geometry";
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
  const outline = freehandOutline({ points: path, closed, pathMode });

  // Each piece is two points: (x, y) at i, i + 1 and at i + 2, i + 3
  for (let i = 0; i < outline.length - 2; i += 2) {
    const d = distanceSquaredToSegment(
      point.x,
      point.y,
      outline[i]!,
      outline[i + 1]!,
      outline[i + 2]!,
      outline[i + 3]!
    );
    if (d <= reach * reach) return true;
  }

  return false;
}

/**
 * Test if a point is inside a closed freehand path
 * (Uses polygon hit test for closed paths)
 */
export function hitTestFreehandFill(point: Point, path: Point[]): boolean {
  return hitTestPolygon(point, path);
}
