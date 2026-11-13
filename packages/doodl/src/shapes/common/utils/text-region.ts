/**
 * Shape-precise text regions
 *
 * Pure geometry that answers "is this character under the mark?" with the mark's
 * own outline (rotated rect, ellipse, polygon, freehand stroke or lasso) instead
 * of its bounding box. No DOM: `text-intersection.ts` feeds it measured character
 * boxes, tests feed it fixture boxes.
 *
 * All functions work in one coordinate space; the caller converts the shape to the
 * space the character boxes are in (see `scaleTextAreaGeometry`).
 */

import type { Bounds, Point } from "../../../types/geometry";
import { distanceToLineSegment } from "./geometry";

// =============================================================================
// GEOMETRY DESCRIPTIONS
// =============================================================================

/** A rectangle, optionally rotated around its centre (degrees, clockwise on screen). */
export interface RectAreaGeometry {
  kind: "rect";
  x: number;
  y: number;
  width: number;
  height: number;
  /** Degrees, clockwise (the canvas `rotate` direction). Default 0. */
  rotation?: number;
}

/** An ellipse, optionally rotated around its centre (degrees, clockwise on screen). */
export interface EllipseAreaGeometry {
  kind: "ellipse";
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  /** Degrees, clockwise (the canvas `rotate` direction). Default 0. */
  rotation?: number;
}

/** A closed polygon (the last vertex joins the first). */
export interface PolygonAreaGeometry {
  kind: "polygon";
  points: Point[];
}

/**
 * A freehand path: a stroke (ink of `strokeWidth`) and, when `closed`, also the
 * area the closed path encloses (a lasso).
 */
export interface FreehandAreaGeometry {
  kind: "freehand";
  points: Point[];
  closed: boolean;
  /** Ink width in the same units as `points`. Never narrower than a hairline when matching. */
  strokeWidth: number;
}

/** What `extractTextFromBounds` can match text against instead of a bounding box. */
export type TextAreaGeometry =
  | RectAreaGeometry
  | EllipseAreaGeometry
  | PolygonAreaGeometry
  | FreehandAreaGeometry;

// =============================================================================
// PURE GEOMETRY
// =============================================================================

/** Rotate `point` around `center` by `degrees` (clockwise when y points down). */
export function rotatePoint(point: Point, center: Point, degrees: number): Point {
  if (!degrees) return { x: point.x, y: point.y };
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  return {
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  };
}

/** The four corners of a (rotated) rectangle, clockwise from its top-left. */
export function rotatedRectCorners(rect: Bounds, rotation = 0): Point[] {
  const center = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  return [
    { x: rect.x, y: rect.y },
    { x: rect.x + rect.width, y: rect.y },
    { x: rect.x + rect.width, y: rect.y + rect.height },
    { x: rect.x, y: rect.y + rect.height },
  ].map((p) => rotatePoint(p, center, rotation));
}

/** Is `point` inside (or on the edge of) a rectangle rotated around its centre? */
export function pointInRotatedRect(
  point: Point,
  rect: Bounds,
  rotation = 0
): boolean {
  const center = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  const local = rotatePoint(point, center, -rotation);
  return (
    local.x >= rect.x &&
    local.x <= rect.x + rect.width &&
    local.y >= rect.y &&
    local.y <= rect.y + rect.height
  );
}

/** Is `point` inside (or on the edge of) an ellipse rotated around its centre? */
export function pointInEllipse(
  point: Point,
  ellipse: { cx: number; cy: number; rx: number; ry: number; rotation?: number }
): boolean {
  if (!(ellipse.rx > 0) || !(ellipse.ry > 0)) return false;
  const local = rotatePoint(
    point,
    { x: ellipse.cx, y: ellipse.cy },
    -(ellipse.rotation ?? 0)
  );
  const dx = (local.x - ellipse.cx) / ellipse.rx;
  const dy = (local.y - ellipse.cy) / ellipse.ry;
  return dx * dx + dy * dy <= 1 + 1e-9;
}

/** Is `point` inside a polygon (even-odd rule; the last vertex joins the first)? */
export function pointInPolygon(point: Point, vertices: Point[]): boolean {
  if (vertices.length < 3) return false;
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const a = vertices[i] as Point;
    const b = vertices[j] as Point;
    if (
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
    ) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * Distance from `point` to a polyline (to the closing segment too when `closed`).
 * A single point is a polyline of length zero; no points are infinitely far.
 */
export function distanceToPolyline(
  point: Point,
  points: Point[],
  closed = false
): number {
  if (points.length === 0) return Infinity;
  if (points.length === 1) {
    const only = points[0] as Point;
    return Math.hypot(point.x - only.x, point.y - only.y);
  }
  let best = Infinity;
  const count = closed ? points.length : points.length - 1;
  for (let i = 0; i < count; i++) {
    const d = distanceToLineSegment(
      point,
      points[i] as Point,
      points[(i + 1) % points.length] as Point
    );
    if (d < best) best = d;
  }
  return best;
}

/** Corners of a box, clockwise from its top-left. */
function boxCorners(box: Bounds): Point[] {
  return rotatedRectCorners(box, 0);
}

function cross(o: Point, a: Point, b: Point): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function onSegment(a: Point, b: Point, p: Point): boolean {
  return (
    Math.min(a.x, b.x) <= p.x &&
    p.x <= Math.max(a.x, b.x) &&
    Math.min(a.y, b.y) <= p.y &&
    p.y <= Math.max(a.y, b.y)
  );
}

/** Do the segments a-b and c-d share a point (touching counts)? */
export function segmentsIntersect(a: Point, b: Point, c: Point, d: Point): boolean {
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  return (
    (d1 === 0 && onSegment(c, d, a)) ||
    (d2 === 0 && onSegment(c, d, b)) ||
    (d3 === 0 && onSegment(a, b, c)) ||
    (d4 === 0 && onSegment(a, b, d))
  );
}

/** Do two closed polygons share any area or edge point (one inside the other counts)? */
export function polygonsIntersect(a: Point[], b: Point[]): boolean {
  if (a.length < 3 || b.length < 3) return false;
  if (pointInPolygon(a[0] as Point, b) || pointInPolygon(b[0] as Point, a)) {
    return true;
  }
  for (let i = 0; i < a.length; i++) {
    const a1 = a[i] as Point;
    const a2 = a[(i + 1) % a.length] as Point;
    for (let j = 0; j < b.length; j++) {
      if (segmentsIntersect(a1, a2, b[j] as Point, b[(j + 1) % b.length] as Point)) {
        return true;
      }
    }
  }
  return false;
}

/** Distance from a segment to an axis-aligned box (0 when they touch or overlap). */
export function distanceSegmentToBox(a: Point, b: Point, box: Bounds): number {
  const inBox = (p: Point): boolean =>
    p.x >= box.x &&
    p.x <= box.x + box.width &&
    p.y >= box.y &&
    p.y <= box.y + box.height;
  if (inBox(a) || inBox(b)) return 0;

  const corners = boxCorners(box);
  for (let i = 0; i < 4; i++) {
    if (segmentsIntersect(a, b, corners[i] as Point, corners[(i + 1) % 4] as Point)) {
      return 0;
    }
  }
  // Disjoint: the closest pair is an endpoint against the box or a corner against the segment.
  const toBox = (p: Point): number =>
    Math.hypot(
      Math.max(box.x - p.x, 0, p.x - (box.x + box.width)),
      Math.max(box.y - p.y, 0, p.y - (box.y + box.height))
    );
  let best = Math.min(toBox(a), toBox(b));
  for (const corner of corners) {
    best = Math.min(best, distanceToLineSegment(corner, a, b));
  }
  return best;
}

/** Distance from a polyline to a box (0 when it touches or crosses it). */
function distancePolylineToBox(points: Point[], closed: boolean, box: Bounds): number {
  if (points.length === 0) return Infinity;
  if (points.length === 1) {
    const p = points[0] as Point;
    return distanceSegmentToBox(p, p, box);
  }
  let best = Infinity;
  const count = closed ? points.length : points.length - 1;
  for (let i = 0; i < count; i++) {
    const d = distanceSegmentToBox(
      points[i] as Point,
      points[(i + 1) % points.length] as Point,
      box
    );
    if (d < best) best = d;
    if (best === 0) return 0;
  }
  return best;
}

function boundsOfPoints(points: Point[]): Bounds {
  if (points.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

// =============================================================================
// GEOMETRY TRANSFORMS AND BOUNDS
// =============================================================================

/**
 * Hairline ink: a freehand stroke narrower than this many units counts as this
 * wide, so a 0-width or invisible-stroke highlighter still marks the text it
 * crosses.
 */
export const MIN_INK_WIDTH = 2;

/** Half of the ink width used for matching a freehand stroke. */
function inkHalfWidth(strokeWidth: number): number {
  return Math.max(strokeWidth, MIN_INK_WIDTH) / 2;
}

/**
 * Map a geometry from canvas coordinates to another space where
 * `p' = p * scale + (originX, originY)` (uniform scale, so rotation is kept and
 * radii and the stroke width scale with it).
 */
export function scaleTextAreaGeometry(
  geometry: TextAreaGeometry,
  scale: number,
  originX: number,
  originY: number
): TextAreaGeometry {
  const map = (p: Point): Point => ({
    x: p.x * scale + originX,
    y: p.y * scale + originY,
  });
  switch (geometry.kind) {
    case "rect":
      return {
        ...geometry,
        x: geometry.x * scale + originX,
        y: geometry.y * scale + originY,
        width: geometry.width * scale,
        height: geometry.height * scale,
      };
    case "ellipse":
      return {
        ...geometry,
        cx: geometry.cx * scale + originX,
        cy: geometry.cy * scale + originY,
        rx: geometry.rx * scale,
        ry: geometry.ry * scale,
      };
    case "polygon":
      return { ...geometry, points: geometry.points.map(map) };
    case "freehand":
      return {
        ...geometry,
        points: geometry.points.map(map),
        strokeWidth: geometry.strokeWidth * scale,
      };
  }
}

/**
 * Axis-aligned bounds that enclose the geometry: the rotated rect's or ellipse's
 * extent, the polygon's vertices, a freehand path inflated by half its ink.
 */
export function getTextAreaBounds(geometry: TextAreaGeometry): Bounds {
  switch (geometry.kind) {
    case "rect":
      return boundsOfPoints(rotatedRectCorners(geometry, geometry.rotation ?? 0));
    case "ellipse": {
      const rad = ((geometry.rotation ?? 0) * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const hx = Math.hypot(geometry.rx * cos, geometry.ry * sin);
      const hy = Math.hypot(geometry.rx * sin, geometry.ry * cos);
      return { x: geometry.cx - hx, y: geometry.cy - hy, width: hx * 2, height: hy * 2 };
    }
    case "polygon":
      return boundsOfPoints(geometry.points);
    case "freehand": {
      const b = boundsOfPoints(geometry.points);
      const half = inkHalfWidth(geometry.strokeWidth);
      return {
        x: b.x - half,
        y: b.y - half,
        width: b.width + half * 2,
        height: b.height + half * 2,
      };
    }
  }
}

// =============================================================================
// REGION
// =============================================================================

/**
 * What a text region answers about character boxes (same space as the region).
 */
export interface TextRegion {
  /** Axis-aligned bounds enclosing the region. */
  bounds: Bounds;
  /** Is this point covered by the mark? */
  containsPoint(point: Point): boolean;
  /**
   * Does this character count as under the mark? Closed shapes (rect, ellipse,
   * polygon, lasso): the box centre is inside. A freehand stroke: also when its
   * ink crosses the middle of the box (see `freehandRegion`).
   */
  containsChar(box: Bounds): boolean;
  /** Does the mark share any area with the box (touching counts)? */
  touchesBox(box: Bounds): boolean;
  /** Height of the box the mark covers, from its topmost to its lowest covered sample. */
  coveredHeight(box: Bounds): number;
}

const HEIGHT_SAMPLE_COLUMNS = [0.25, 0.5, 0.75];
const HEIGHT_SAMPLE_ROWS = 12;

/** Vertical extent of `box` covered according to `contains`, by sampling. */
function sampledCoveredHeight(
  contains: (p: Point) => boolean,
  box: Bounds
): number {
  if (box.height <= 0) return 0;
  const step = box.height / HEIGHT_SAMPLE_ROWS;
  let first = -1;
  let last = -1;
  for (let row = 0; row <= HEIGHT_SAMPLE_ROWS; row++) {
    for (const column of HEIGHT_SAMPLE_COLUMNS) {
      if (contains({ x: box.x + box.width * column, y: box.y + row * step })) {
        if (first < 0) first = row;
        last = row;
        break;
      }
    }
  }
  return first < 0 ? 0 : Math.max((last - first) * step, step);
}

function centerOf(box: Bounds): Point {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** A region from a closed outline given by `inside` and the outline polygon. */
function closedRegion(
  bounds: Bounds,
  inside: (p: Point) => boolean,
  outline: Point[]
): TextRegion {
  return {
    bounds,
    containsPoint: inside,
    containsChar: (box) => inside(centerOf(box)),
    touchesBox: (box) => polygonsIntersect(outline, boxCorners(box)),
    coveredHeight: (box) => sampledCoveredHeight(inside, box),
  };
}

/** Ellipse outline, for the intersection test against a box. */
function ellipseTouchesBox(
  ellipse: { cx: number; cy: number; rx: number; ry: number; rotation?: number },
  box: Bounds
): boolean {
  if (!(ellipse.rx > 0) || !(ellipse.ry > 0)) return false;
  // In the ellipse's own frame it is the unit circle and the box some quad: the
  // disc touches the quad when the origin is in it or an edge passes within 1.
  const center = { x: ellipse.cx, y: ellipse.cy };
  const quad = boxCorners(box).map((p) => {
    const local = rotatePoint(p, center, -(ellipse.rotation ?? 0));
    return { x: (local.x - ellipse.cx) / ellipse.rx, y: (local.y - ellipse.cy) / ellipse.ry };
  });
  return (
    pointInPolygon({ x: 0, y: 0 }, quad) ||
    distanceToPolyline({ x: 0, y: 0 }, quad, true) <= 1 + 1e-9
  );
}

/**
 * Share of a freehand box's height, centred, that the ink must cross for a
 * character to count: the middle 70% of the box. A stroke along the very top or
 * bottom edge of a line (an underline, a graze of the line above) is not on the
 * characters.
 */
const INK_CORE_RATIO = 0.7;

/**
 * Freehand coverage: the stroke's swept area (the path widened by half its ink on
 * each side; a hairline at least) and, when the path is closed, the area it
 * encloses. A character counts when its centre is enclosed, or the ink crosses the
 * middle 70% of its box.
 */
function freehandRegion(geometry: FreehandAreaGeometry): TextRegion {
  const { points, closed } = geometry;
  const half = inkHalfWidth(geometry.strokeWidth);
  const bounds = getTextAreaBounds(geometry);
  const enclosed = (p: Point): boolean => closed && pointInPolygon(p, points);
  const inInk = (p: Point): boolean => distanceToPolyline(p, points, closed) <= half;
  const containsPoint = (p: Point): boolean => enclosed(p) || inInk(p);

  const overlapsBounds = (box: Bounds): boolean =>
    box.x <= bounds.x + bounds.width &&
    box.x + box.width >= bounds.x &&
    box.y <= bounds.y + bounds.height &&
    box.y + box.height >= bounds.y;

  const touchesBox = (box: Bounds): boolean => {
    if (!overlapsBounds(box)) return false;
    if (distancePolylineToBox(points, closed, box) <= half) return true;
    return closed && polygonsIntersect(points, boxCorners(box));
  };

  return {
    bounds,
    containsPoint,
    containsChar(box) {
      if (!overlapsBounds(box)) return false;
      if (enclosed(centerOf(box))) return true;
      const margin = (box.height * (1 - INK_CORE_RATIO)) / 2;
      const core: Bounds = {
        x: box.x,
        y: box.y + margin,
        width: box.width,
        height: box.height - margin * 2,
      };
      return distancePolylineToBox(points, closed, core) <= half;
    },
    touchesBox,
    coveredHeight(box) {
      if (!touchesBox(box)) return 0;
      // The ink may be thinner than the sampling step.
      return Math.max(
        sampledCoveredHeight(containsPoint, box),
        Math.min(box.height, half * 2)
      );
    },
  };
}

/** Build the region of a geometry (in the space the geometry is given in). */
export function createTextRegion(geometry: TextAreaGeometry): TextRegion {
  switch (geometry.kind) {
    case "rect": {
      const rotation = geometry.rotation ?? 0;
      return closedRegion(
        getTextAreaBounds(geometry),
        (p) => pointInRotatedRect(p, geometry, rotation),
        rotatedRectCorners(geometry, rotation)
      );
    }
    case "ellipse": {
      const region = closedRegion(
        getTextAreaBounds(geometry),
        (p) => pointInEllipse(p, geometry),
        []
      );
      return { ...region, touchesBox: (box) => ellipseTouchesBox(geometry, box) };
    }
    case "polygon":
      return closedRegion(
        getTextAreaBounds(geometry),
        (p) => pointInPolygon(p, geometry.points),
        geometry.points
      );
    case "freehand":
      return freehandRegion(geometry);
  }
}
