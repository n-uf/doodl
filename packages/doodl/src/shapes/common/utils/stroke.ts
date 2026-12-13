/**
 * Stroke geometry helpers — alignment, screen-space widths, dirty padding.
 */

import type {
  ShapeShadow,
  ShapeStyle,
  StrokeAlign,
} from "../../../types/style";

export interface RectGeom {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Convert a style length to page units.
 * When `screenSpace` is true, `value` is CSS px and is divided by page scale.
 */
export function resolveStyleLength(
  value: number,
  screenSpace: boolean,
  scale: number
): number {
  if (!screenSpace) return value;
  const safeScale = scale === 0 ? 1 : scale;
  return value / safeScale;
}

/**
 * The width (page units) a shape's main stroke is drawn with.
 * `screenSpaceStroke` strokes are CSS px divided by the scale; scaled strokes
 * are never thinner than `minStrokePx` CSS px on screen (a render-only floor:
 * the stored width is not changed, and 0 means no floor).
 */
export function resolveStrokeWidth(
  style: ShapeStyle,
  scale: number,
  minStrokePx: number = 0
): number {
  const screenSpace = style.screenSpaceStroke ?? false;
  const width = resolveStyleLength(style.strokeWidth ?? 2, screenSpace, scale);
  if (screenSpace || !(minStrokePx > 0) || width <= 0) return width;
  return Math.max(width, resolveStyleLength(minStrokePx, true, scale));
}

/**
 * Inflate (positive) or deflate (negative) a rect uniformly.
 */
export function inflateRect(rect: RectGeom, amount: number): RectGeom {
  return {
    x: rect.x - amount,
    y: rect.y - amount,
    width: rect.width + amount * 2,
    height: rect.height + amount * 2,
  };
}

/**
 * Adjust a path rect so a centered canvas stroke paints inside / outside / center.
 * Also returns the corner radius to use for the stroked path.
 */
export function alignedStrokeRect(
  rect: RectGeom,
  strokeWidth: number,
  align: StrokeAlign,
  cornerRadius = 0
): { rect: RectGeom; cornerRadius: number } {
  if (strokeWidth <= 0 || align === "center") {
    return { rect, cornerRadius };
  }

  const half = strokeWidth / 2;
  if (align === "outside") {
    return {
      rect: inflateRect(rect, half),
      cornerRadius: cornerRadius > 0 ? cornerRadius + half : 0,
    };
  }

  // inside
  const inset = Math.min(half, rect.width / 2, rect.height / 2);
  return {
    rect: inflateRect(rect, -inset),
    cornerRadius: Math.max(0, cornerRadius - inset),
  };
}

/**
 * Ellipse radii adjustment for strokeAlign (page units).
 */
export function alignedEllipseRadii(
  rx: number,
  ry: number,
  strokeWidth: number,
  align: StrokeAlign
): { rx: number; ry: number } {
  if (strokeWidth <= 0 || align === "center") {
    return { rx, ry };
  }
  const half = strokeWidth / 2;
  if (align === "outside") {
    return { rx: rx + half, ry: ry + half };
  }
  return {
    rx: Math.max(0, rx - half),
    ry: Math.max(0, ry - half),
  };
}

/**
 * Apply dash / cap / join / miter for a stroke already sized in page units.
 * Dash segments and dashOffset are converted when `screenSpaceStroke` is set.
 */
export function applyStrokePaint(
  ctx: CanvasRenderingContext2D,
  style: ShapeStyle,
  strokeWidthPage: number,
  scale: number,
  defaults?: {
    lineCap?: CanvasLineCap;
    lineJoin?: CanvasLineJoin;
  }
): void {
  const screenSpace = style.screenSpaceStroke ?? false;
  ctx.lineWidth = strokeWidthPage;
  ctx.lineCap = style.strokeLineCap ?? defaults?.lineCap ?? "butt";
  ctx.lineJoin = style.strokeLineJoin ?? defaults?.lineJoin ?? "miter";
  if (style.miterLimit !== undefined) {
    ctx.miterLimit = style.miterLimit;
  }

  if (style.strokeDash !== undefined && style.strokeDash.length > 0) {
    ctx.setLineDash(
      style.strokeDash.map((segment) =>
        resolveStyleLength(segment, screenSpace, scale)
      )
    );
    ctx.lineDashOffset =
      style.strokeDashOffset !== undefined
        ? resolveStyleLength(style.strokeDashOffset, screenSpace, scale)
        : 0;
  } else {
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
  }
}

/**
 * Apply canvas shadow from style (CSS-pixel blur/offsets).
 */
export function applyShapeShadow(
  ctx: CanvasRenderingContext2D,
  shadow: ShapeShadow | undefined
): void {
  if (shadow === undefined) {
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    return;
  }
  ctx.shadowColor = shadow.color;
  ctx.shadowBlur = shadow.blur ?? 0;
  ctx.shadowOffsetX = shadow.offsetX ?? 0;
  ctx.shadowOffsetY = shadow.offsetY ?? 0;
}

/**
 * How far (page units, never too little) a shape's style paints past its
 * bounds: the region to repaint reaches that far, so no stroke, outline, glow
 * or shadow is cut. Without a `strokeLineJoin` the corners count as mitred.
 */
export function styleRenderPadding(
  style: ShapeStyle,
  scale: number,
  minStrokePx: number = 0
): number {
  const { outline, shadow } = style;
  const toPage = (value: number): number =>
    resolveStyleLength(value, style.screenSpaceStroke ?? false, scale);
  // Canvas blurs and shadow offsets do not scale; a blur fades out within 1.5 times its size
  const blur = (size: number): number => (size * 1.5) / (scale || 1);

  // Half the width, all of it outside; times 1.5 for a corner or a square cap
  // at an angle, or the miter limit where corners are mitred
  let pad =
    resolveStrokeWidth(style, scale, minStrokePx) *
    (style.strokeAlign === "outside" ? 1 : 0.5) *
    Math.max(
      1.5,
      // (a limit of 0 is none a canvas takes)
      (style.strokeLineJoin ?? "miter") === "miter" ? style.miterLimit || 10 : 0
    );
  if (outline) {
    // Inside the shape (an offset below zero) it reaches no farther than the shape
    pad += Math.max(0, toPage((outline.strokeWidth ?? 2) + (outline.offset ?? 0)));
    if (outline.glow) pad += blur(outline.glow.blur ?? 12);
  }
  if (shadow) {
    pad +=
      blur(shadow.blur ?? 0) +
      blur(Math.max(Math.abs(shadow.offsetX ?? 0), Math.abs(shadow.offsetY ?? 0)));
  }
  return pad + 2;
}
