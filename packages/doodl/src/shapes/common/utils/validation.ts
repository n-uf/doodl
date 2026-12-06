/**
 * Common validation utilities
 */

import type { Point } from "../../../types/geometry";
import type { ShapeStyle, StrokeAlign } from "../../../types/style";

const STROKE_ALIGNS: ReadonlySet<StrokeAlign> = new Set([
  "center",
  "outside",
  "inside",
]);

const LINE_CAPS: ReadonlySet<CanvasLineCap> = new Set([
  "butt",
  "round",
  "square",
]);

const LINE_JOINS: ReadonlySet<CanvasLineJoin> = new Set([
  "round",
  "bevel",
  "miter",
]);

/**
 * Validate a point object
 */
export function isValidPoint(obj: unknown): obj is Point {
  return (
    typeof obj === "object" &&
    obj !== null &&
    typeof (obj as Point).x === "number" &&
    typeof (obj as Point).y === "number" &&
    !isNaN((obj as Point).x) &&
    !isNaN((obj as Point).y)
  );
}

/**
 * Validate a list of rects (bounds): finite numbers, no negative size.
 * What the shapes made of rects (regions, text highlights) hold.
 */
export function isValidRects(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.every((rect: unknown) => {
      if (typeof rect !== "object" || rect === null) return false;
      const { x, y, width, height } = rect as Record<string, unknown>;
      return (
        typeof x === "number" &&
        typeof y === "number" &&
        typeof width === "number" &&
        typeof height === "number" &&
        isFinite(x) &&
        isFinite(y) &&
        isFinite(width) &&
        isFinite(height) &&
        width >= 0 &&
        height >= 0
      );
    })
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** True when each listed field is either absent or of the given `typeof`. */
function fieldsAre(
  obj: Record<string, unknown>,
  type: "number" | "string" | "boolean",
  keys: readonly string[]
): boolean {
  return keys.every((key) => obj[key] === undefined || typeof obj[key] === type);
}

function isValidOutline(value: unknown): boolean {
  if (!isObject(value) || typeof value.stroke !== "string") return false;
  if (
    !fieldsAre(value, "number", [
      "strokeWidth",
      "offset",
      "armLength",
      "strokeOpacity",
    ])
  ) {
    return false;
  }
  if (
    value.style !== undefined &&
    value.style !== "ring" &&
    value.style !== "corner-bracket"
  ) {
    return false;
  }
  if (value.strokeDash !== undefined && !Array.isArray(value.strokeDash)) {
    return false;
  }
  const glow = value.glow;
  if (glow === undefined) return true;
  return (
    isObject(glow) &&
    typeof glow.color === "string" &&
    fieldsAre(glow, "number", ["blur"])
  );
}

function isValidShadow(value: unknown): boolean {
  return (
    isObject(value) &&
    typeof value.color === "string" &&
    fieldsAre(value, "number", ["blur", "offsetX", "offsetY"])
  );
}

/**
 * Validate a shape style object
 */
export function isValidStyle(obj: unknown): obj is ShapeStyle {
  if (!isObject(obj)) return false;
  const style = obj as Record<string, unknown> & ShapeStyle;

  if (!fieldsAre(style, "string", ["fill", "stroke", "blendMode"])) return false;
  if (
    !fieldsAre(style, "number", [
      "fillOpacity",
      "strokeWidth",
      "strokeOpacity",
      "strokeDashOffset",
      "miterLimit",
      "cornerRadius",
    ])
  ) {
    return false;
  }
  if (!fieldsAre(style, "boolean", ["screenSpaceStroke"])) return false;
  if (style.strokeDash !== undefined && !Array.isArray(style.strokeDash)) {
    return false;
  }
  if (
    style.strokeAlign !== undefined &&
    !STROKE_ALIGNS.has(style.strokeAlign)
  ) {
    return false;
  }
  if (
    style.strokeLineCap !== undefined &&
    !LINE_CAPS.has(style.strokeLineCap)
  ) {
    return false;
  }
  if (
    style.strokeLineJoin !== undefined &&
    !LINE_JOINS.has(style.strokeLineJoin)
  ) {
    return false;
  }
  if (style.outline !== undefined && !isValidOutline(style.outline)) {
    return false;
  }
  if (style.shadow !== undefined && !isValidShadow(style.shadow)) {
    return false;
  }

  return true;
}

/**
 * Validate base shape properties (id, type, style)
 */
export function hasValidDrawShape(obj: unknown, expectedType: string): boolean {
  if (typeof obj !== "object" || obj === null) return false;
  const shape = obj as { id?: unknown; type?: unknown; style?: unknown };

  if (typeof shape.id !== "string" || shape.id.length === 0) return false;
  if (shape.type !== expectedType) return false;
  if (!isValidStyle(shape.style)) return false;

  return true;
}
