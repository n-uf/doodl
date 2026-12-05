/**
 * Geometry the overlay needs on the core's shapes: keeping marks inside the
 * area they were drawn in, and the box they cover.
 *
 * Pure functions over plain shape data (no DOM), so they run in Node.
 */

import { getShapeBounds } from "@n-uf/doodl";
import type { DrawShape, EllipseShape, FreehandShape, PolygonShape, RectShape } from "@n-uf/doodl";
import type { NoteBox } from "./notes";

/** Below this size (px) a rect or ellipse is a line or a dot, not a mark worth keeping. */
const MIN_EXTENT = 1;

const clamp = (value: number, max: number): number => Math.min(max, Math.max(0, value));

/**
 * Clamp a shape to the canvas's logical size: a note never extends past the
 * area it was drawn in. Every point is moved inside `[0, width] x [0, height]`.
 *
 * Returns null when nothing usable is left (a rect or ellipse squeezed to a
 * line, a path squeezed to one point), which happens to a mark drawn entirely
 * outside the canvas. Shape types the overlay does not draw pass through
 * unchanged.
 */
export function clampShape(shape: DrawShape, width: number, height: number): DrawShape | null {
  switch (shape.type) {
    case "rect": {
      const rect = shape as RectShape;
      const x1 = clamp(rect.x, width);
      const y1 = clamp(rect.y, height);
      const x2 = clamp(rect.x + rect.width, width);
      const y2 = clamp(rect.y + rect.height, height);
      if (x2 - x1 < MIN_EXTENT || y2 - y1 < MIN_EXTENT) return null;
      return { ...rect, x: x1, y: y1, width: x2 - x1, height: y2 - y1 } as RectShape;
    }
    case "ellipse": {
      const ellipse = shape as EllipseShape;
      const x1 = clamp(ellipse.cx - ellipse.rx, width);
      const y1 = clamp(ellipse.cy - ellipse.ry, height);
      const x2 = clamp(ellipse.cx + ellipse.rx, width);
      const y2 = clamp(ellipse.cy + ellipse.ry, height);
      if (x2 - x1 < MIN_EXTENT || y2 - y1 < MIN_EXTENT) return null;
      return {
        ...ellipse,
        cx: (x1 + x2) / 2,
        cy: (y1 + y2) / 2,
        rx: (x2 - x1) / 2,
        ry: (y2 - y1) / 2,
      } as EllipseShape;
    }
    case "freehand":
    case "polygon": {
      const path = shape as FreehandShape | PolygonShape;
      const points = path.points.map((p) => ({ x: clamp(p.x, width), y: clamp(p.y, height) }));
      const first = points[0];
      if (!first || points.every((p) => p.x === first.x && p.y === first.y)) return null;
      return { ...path, points } as FreehandShape | PolygonShape;
    }
    default:
      return shape;
  }
}

/**
 * A shape scaled by `scale` and moved by (dx, dy): a note's mark in anchor px put where it is on the screen. The stroke
 * is scaled with it (the layer draws marks through a scaled canvas). Shape types the overlay does not draw pass through.
 */
export function placeShape(shape: DrawShape, scale: number, dx: number, dy: number): DrawShape {
  const at = (x: number, y: number): { x: number; y: number } => ({ x: x * scale + dx, y: y * scale + dy });
  const style = scale === 1 || shape.style.strokeWidth === undefined ? shape.style : { ...shape.style, strokeWidth: shape.style.strokeWidth * scale };
  switch (shape.type) {
    case "rect": {
      const rect = shape as RectShape;
      return { ...rect, ...at(rect.x, rect.y), width: rect.width * scale, height: rect.height * scale, style } as RectShape;
    }
    case "ellipse": {
      const ellipse = shape as EllipseShape;
      const c = at(ellipse.cx, ellipse.cy);
      return { ...ellipse, cx: c.x, cy: c.y, rx: ellipse.rx * scale, ry: ellipse.ry * scale, style } as EllipseShape;
    }
    case "freehand":
    case "polygon": {
      const path = shape as FreehandShape | PolygonShape;
      return { ...path, points: path.points.map((p) => at(p.x, p.y)), style } as FreehandShape | PolygonShape;
    }
    default:
      return shape;
  }
}

/** The box that holds all shapes (their geometry, not their stroke), or null for none. */
export function shapesBox(shapes: readonly DrawShape[]): NoteBox | null {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const shape of shapes) {
    const b = getShapeBounds(shape);
    left = Math.min(left, b.x);
    top = Math.min(top, b.y);
    right = Math.max(right, b.x + b.width);
    bottom = Math.max(bottom, b.y + b.height);
  }
  if (!(left <= right) || !(top <= bottom)) return null;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Half the widest stroke, plus a pixel for anti-aliasing: how far marks reach past their geometry. */
export function strokePad(shapes: readonly DrawShape[]): number {
  let widest = 0;
  for (const shape of shapes) widest = Math.max(widest, shape.style.strokeWidth ?? 2);
  return Math.ceil(widest / 2) + 2;
}

/** The box the marks are drawn in, in anchor px: their geometry with room for the stroke. Undefined for no marks. */
export function marksExtent(shapes: readonly DrawShape[]): NoteBox | undefined {
  const box = shapesBox(shapes);
  if (!box) return undefined;
  const pad = strokePad(shapes);
  return { x: box.x - pad, y: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2 };
}

/** Grow a box so it is at least `min` px on each side, around its centre (anchoring wants a box with some area). */
export function atLeast(box: NoteBox, min: number): NoteBox {
  const width = Math.max(box.width, min);
  const height = Math.max(box.height, min);
  return { x: box.x - (width - box.width) / 2, y: box.y - (height - box.height) / 2, width, height };
}
