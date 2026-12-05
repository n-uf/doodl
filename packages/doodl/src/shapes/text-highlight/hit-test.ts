/**
 * Text Highlight hit testing
 */

import type { Point } from "../../types/geometry";
import {
  isPointInBounds,
  isPointNearBoundsEdge,
} from "../common/utils/geometry";
import type { TextHighlightShape } from "./types";

/**
 * Test if a point is inside any of the highlight rects (fill)
 */
export function hitTestTextHighlight(
  point: Point,
  shape: TextHighlightShape
): boolean {
  return shape.rects.some((rect) => isPointInBounds(point, rect));
}

/**
 * Test if a point is on the stroke of any highlight rect
 * (Usually not applicable for highlights, but provided for completeness)
 */
export function hitTestTextHighlightStroke(
  point: Point,
  shape: TextHighlightShape,
  tolerance: number
): boolean {
  return shape.rects.some((rect) =>
    isPointNearBoundsEdge(point, rect, tolerance)
  );
}
