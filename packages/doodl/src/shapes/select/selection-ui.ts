/**
 * Selection UI - Outlines, handles, rendering
 *
 * Renders selection bounds and resize handles for selected shapes.
 * Uses pixel snapping for crisp 1px lines on all displays.
 */

import type { Bounds, DrawShape, Point } from "../../types";
import { getShapeBounds, isEditable } from "../../types";
import { HANDLE_SIZE } from "../../config";
import { isPointInBounds, mergeBounds } from "../common/utils/geometry";
import { getShapeRenderContext } from "../common/utils/render-context";
import { safeScale } from "../common/utils/scale";

// =============================================================================
// CONFIGURATION
// =============================================================================

/**
 * Handle size in CSS pixels, drawn and hit-tested at any scale (one source
 * with config.ts)
 */
export { HANDLE_SIZE };

/** Handle border width */
export const HANDLE_BORDER_WIDTH = 1;

/** Selection outline width */
export const SELECTION_OUTLINE_WIDTH = 1;

/** Selection outline color */
export const SELECTION_OUTLINE_COLOR = "#3B82F6";

/** Selection outline dash pattern */
export const SELECTION_OUTLINE_DASH = [4, 4];

/** Handle fill color */
export const HANDLE_FILL_COLOR = "#FFFFFF";

/** Handle border color */
export const HANDLE_BORDER_COLOR = "#3B82F6";

// =============================================================================
// HANDLE POSITIONS
// =============================================================================

/**
 * Handle position identifiers
 */
export type HandlePosition =
  | "top-left"
  | "top"
  | "top-right"
  | "right"
  | "bottom-right"
  | "bottom"
  | "bottom-left"
  | "left";

/**
 * Get handle positions for a bounding box: the top-left corner of each
 * handle's box, in shape units. A handle is `HANDLE_SIZE` CSS pixels, so
 * `HANDLE_SIZE / scale` shape units at `scale` (default 1).
 */
export function getHandlePositions(
  bounds: Bounds,
  scale: number = 1
): Map<HandlePosition, Point> {
  const halfHandle = HANDLE_SIZE / safeScale(scale) / 2;
  const { x, y, width, height } = bounds;

  return new Map<HandlePosition, Point>([
    ["top-left", { x: x - halfHandle, y: y - halfHandle }],
    ["top", { x: x + width / 2 - halfHandle, y: y - halfHandle }],
    ["top-right", { x: x + width - halfHandle, y: y - halfHandle }],
    ["right", { x: x + width - halfHandle, y: y + height / 2 - halfHandle }],
    ["bottom-right", { x: x + width - halfHandle, y: y + height - halfHandle }],
    ["bottom", { x: x + width / 2 - halfHandle, y: y + height - halfHandle }],
    ["bottom-left", { x: x - halfHandle, y: y + height - halfHandle }],
    ["left", { x: x - halfHandle, y: y + height / 2 - halfHandle }],
  ]);
}

/**
 * Get cursor for a handle position
 */
export function getHandleCursor(position: HandlePosition): string {
  switch (position) {
    case "top-left":
    case "bottom-right":
      return "nwse-resize";
    case "top-right":
    case "bottom-left":
      return "nesw-resize";
    case "top":
    case "bottom":
      return "ns-resize";
    case "left":
    case "right":
      return "ew-resize";
  }
}

/**
 * Hit test for handle at a point
 *
 * `tolerance` is extra CSS pixels on each side of a handle (default 0; the
 * Select tool passes `HANDLE_HIT_TOLERANCE`). The handle and its padding are
 * the same size on screen at any `scale` (default 1).
 */
export function hitTestHandle(
  point: Point,
  bounds: Bounds,
  tolerance: number = 0,
  scale: number = 1
): HandlePosition | null {
  const s = safeScale(scale);
  const positions = getHandlePositions(bounds, s);
  const pad = tolerance / s;
  const size = HANDLE_SIZE / s;

  for (const [position, handlePoint] of positions) {
    const handleBounds: Bounds = {
      x: handlePoint.x - pad,
      y: handlePoint.y - pad,
      width: size + pad * 2,
      height: size + pad * 2,
    };

    if (isPointInBounds(point, handleBounds)) {
      return position;
    }
  }

  return null;
}

// =============================================================================
// RENDERING
// =============================================================================

/**
 * Render selection outline for a shape
 */
export function renderSelectionOutline(
  ctx: CanvasRenderingContext2D,
  shape: DrawShape
): void {
  const bounds = getShapeBounds(shape, ctx);
  renderSelectionBounds(ctx, bounds);
}

/**
 * The scale the selection UI is drawn at: the instance's render scale, which
 * the render driver sets while it paints (1 outside a render). The UI is sized
 * in CSS pixels, so it is divided by this scale.
 */
function selectionScale(scale: number | undefined): number {
  return safeScale(scale ?? getShapeRenderContext().scale);
}

/** A coordinate rounded to a whole CSS pixel on screen, in shape units */
function snapPx(value: number, scale: number): number {
  return Math.round(value * scale) / scale;
}

/** The same, on the pixel's centre, so a 1 px line is crisp */
function snapLinePx(value: number, scale: number): number {
  return (Math.round(value * scale) + 0.5) / scale;
}

/**
 * Render selection outline for bounds
 *
 * Uses pixel snapping for crisp 1px lines. The line and its dashes are
 * `SELECTION_OUTLINE_WIDTH` and `SELECTION_OUTLINE_DASH` CSS pixels at any
 * `scale` (default: the render scale).
 */
export function renderSelectionBounds(
  ctx: CanvasRenderingContext2D,
  bounds: Bounds,
  scale?: number
): void {
  const s = selectionScale(scale);
  ctx.save();

  ctx.strokeStyle = SELECTION_OUTLINE_COLOR;
  ctx.lineWidth = SELECTION_OUTLINE_WIDTH / s;
  ctx.setLineDash(SELECTION_OUTLINE_DASH.map((d) => d / s));

  // Snap to pixel boundaries for crisp 1px lines
  // The +0.5 offset ensures the line falls on physical pixels
  const x = snapLinePx(bounds.x, s);
  const y = snapLinePx(bounds.y, s);
  const w = snapPx(bounds.width, s);
  const h = snapPx(bounds.height, s);

  ctx.strokeRect(x, y, w, h);

  ctx.restore();
}

/**
 * Render resize handles for a shape
 */
export function renderSelectionHandles(
  ctx: CanvasRenderingContext2D,
  shape: DrawShape
): void {
  const bounds = getShapeBounds(shape, ctx);
  renderHandlesForBounds(ctx, bounds);
}

/**
 * Render resize handles for bounds
 *
 * Uses pixel snapping for crisp handle borders.
 */
export function renderHandlesForBounds(
  ctx: CanvasRenderingContext2D,
  bounds: Bounds,
  scale?: number
): void {
  const s = selectionScale(scale);
  const size = HANDLE_SIZE / s;
  ctx.save();

  const positions = getHandlePositions(bounds, s);

  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- _position is intentionally unused in destructuring
  for (const [_position, point] of positions) {
    // Snap to pixel boundaries for crisp rendering
    const x = snapPx(point.x, s);
    const y = snapPx(point.y, s);

    // Fill (no snapping offset needed for fills)
    ctx.fillStyle = HANDLE_FILL_COLOR;
    ctx.fillRect(x, y, size, size);

    // Border with pixel snapping for crisp 1px stroke
    ctx.strokeStyle = HANDLE_BORDER_COLOR;
    ctx.lineWidth = HANDLE_BORDER_WIDTH / s;
    ctx.setLineDash([]);
    ctx.strokeRect(snapLinePx(point.x, s), snapLinePx(point.y, s), size, size);
  }

  ctx.restore();
}

/**
 * Render complete selection (outline + handles) for a shape.
 * Non-editable shapes get outline only (no resize chrome).
 */
export function renderSelection(
  ctx: CanvasRenderingContext2D,
  shape: DrawShape
): void {
  renderSelectionOutline(ctx, shape);
  if (isEditable(shape.behavior)) {
    renderSelectionHandles(ctx, shape);
  }
}

/**
 * Render complete selection for multiple shapes
 */
export function renderMultiSelection(
  ctx: CanvasRenderingContext2D,
  shapes: DrawShape[]
): void {
  if (shapes.length === 0) return;

  // Render individual outlines
  for (const shape of shapes) {
    renderSelectionOutline(ctx, shape);
  }

  // Render handles only on the combined bounding box
  const combinedBounds = getCombinedBounds(shapes, ctx);
  if (combinedBounds) {
    renderHandlesForBounds(ctx, combinedBounds);
  }
}

/**
 * Get combined bounding box of multiple shapes
 * (`ctx`: optional canvas context used to measure text)
 */
export function getCombinedBounds(
  shapes: DrawShape[],
  ctx?: CanvasRenderingContext2D
): Bounds | null {
  if (shapes.length === 0) return null;
  const allBounds = shapes.map((shape) => getShapeBounds(shape, ctx));
  return mergeBounds(allBounds);
}
