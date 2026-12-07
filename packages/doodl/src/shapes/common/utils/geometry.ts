/**
 * Geometry utilities shared across shapes
 */

import type { Bounds, Point } from "../../../types/geometry";
import type { DrawModifiers } from "../../../types/input";

// =============================================================================
// CONSTANTS
// =============================================================================

/**
 * Default tolerance for stroke hit testing. One source with config.ts: CSS
 * pixels on screen, so shape units at scale 1. A caller at another scale
 * passes `DEFAULT_HIT_TOLERANCE / scale`.
 */
export { DEFAULT_HIT_TOLERANCE as DEFAULT_STROKE_TOLERANCE } from "../../../config";

// =============================================================================
// POINT UTILITIES
// =============================================================================

/**
 * Calculate distance between two points
 */
export function distanceBetweenPoints(p1: Point, p2: Point): number {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Squared distance from the point (px, py) to the segment (x0, y0)–(x1, y1).
 * Takes numbers, so a caller testing many segments allocates nothing.
 */
export function distanceSquaredToSegment(
  px: number,
  py: number,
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
    t = ((px - x0) * dx + (py - y0) * dy) / lengthSquared;
    t = Math.max(0, Math.min(1, t));
  }

  const ex = px - (x0 + t * dx);
  const ey = py - (y0 + t * dy);
  return ex * ex + ey * ey;
}

/**
 * Calculate distance from a point to a line segment
 */
export function distanceToLineSegment(
  point: Point,
  p1: Point,
  p2: Point
): number {
  return Math.sqrt(
    distanceSquaredToSegment(point.x, point.y, p1.x, p1.y, p2.x, p2.y)
  );
}

// =============================================================================
// BOUNDS UTILITIES
// =============================================================================

/**
 * Test if a point is inside bounds
 */
export function isPointInBounds(point: Point, bounds: Bounds): boolean {
  return (
    point.x >= bounds.x &&
    point.x <= bounds.x + bounds.width &&
    point.y >= bounds.y &&
    point.y <= bounds.y + bounds.height
  );
}

/**
 * Test if a point is within `tolerance` of the edges of bounds (the outline,
 * each side extended by the tolerance at both ends)
 */
export function isPointNearBoundsEdge(
  point: Point,
  bounds: Bounds,
  tolerance: number
): boolean {
  const right = bounds.x + bounds.width;
  const bottom = bounds.y + bounds.height;
  const withinX = point.x >= bounds.x - tolerance && point.x <= right + tolerance;
  const withinY = point.y >= bounds.y - tolerance && point.y <= bottom + tolerance;
  const nearVertical =
    Math.abs(point.x - bounds.x) <= tolerance ||
    Math.abs(point.x - right) <= tolerance;
  const nearHorizontal =
    Math.abs(point.y - bounds.y) <= tolerance ||
    Math.abs(point.y - bottom) <= tolerance;
  return (nearVertical && withinY) || (nearHorizontal && withinX);
}

/**
 * Calculate drawing bounds from start/current points with modifier support
 * - Shift: Constrain to square (equal width/height)
 * - Alt: Draw from center
 */
export function calculateDrawingBounds(
  startPoint: Point,
  currentPoint: Point,
  modifiers: DrawModifiers
): Bounds {
  let width = currentPoint.x - startPoint.x;
  let height = currentPoint.y - startPoint.y;

  if (modifiers.shift) {
    const maxDim = Math.max(Math.abs(width), Math.abs(height));
    width = Math.sign(width) * maxDim;
    height = Math.sign(height) * maxDim;
  }

  if (modifiers.alt) {
    return {
      x: startPoint.x - Math.abs(width),
      y: startPoint.y - Math.abs(height),
      width: Math.abs(width) * 2,
      height: Math.abs(height) * 2,
    };
  }

  const x = width < 0 ? startPoint.x + width : startPoint.x;
  const y = height < 0 ? startPoint.y + height : startPoint.y;

  return {
    x,
    y,
    width: Math.abs(width),
    height: Math.abs(height),
  };
}

/**
 * Merge multiple bounds into one encompassing bounds
 */
export function mergeBounds(boundsList: Bounds[]): Bounds | null {
  if (boundsList.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const bounds of boundsList) {
    minX = Math.min(minX, bounds.x);
    minY = Math.min(minY, bounds.y);
    maxX = Math.max(maxX, bounds.x + bounds.width);
    maxY = Math.max(maxY, bounds.y + bounds.height);
  }

  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

/**
 * Convert bounds to ellipse parameters (center and radii)
 */
export function boundsToEllipse(bounds: Bounds): {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
} {
  return {
    cx: bounds.x + bounds.width / 2,
    cy: bounds.y + bounds.height / 2,
    rx: bounds.width / 2,
    ry: bounds.height / 2,
  };
}
