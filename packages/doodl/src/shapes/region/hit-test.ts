/**
 * Region shape hit testing
 */

import type { Point } from "../../types/geometry";
import {
  isPointInBounds,
  isPointNearBoundsEdge,
} from "../common/utils/geometry";
import type { RegionShape } from "./types";

/**
 * Test if a point is inside any of the region rects (fill)
 */
export function hitTestRegion(point: Point, shape: RegionShape): boolean {
  return shape.rects.some((rect) => isPointInBounds(point, rect));
}

/**
 * Test if a point is on the stroke of any region rect
 */
export function hitTestRegionStroke(
  point: Point,
  shape: RegionShape,
  tolerance: number
): boolean {
  return shape.rects.some((rect) =>
    isPointNearBoundsEdge(point, rect, tolerance)
  );
}
