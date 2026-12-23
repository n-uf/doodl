/**
 * Freehand path renderer
 */

import type { FreehandShape } from "../../types";
import { mapBlendMode } from "../common/utils/canvas";
import { getShapeRenderContext } from "../common/utils/render-context";
import {
  applyShapeShadow,
  applyStrokePaint,
  resolveStrokeWidth,
} from "../common/utils/stroke";
import { traceFreehand } from "./outline";

/**
 * Render a freehand path
 */
export function renderFreehand(
  ctx: CanvasRenderingContext2D,
  freehand: FreehandShape,
): void {
  if (freehand.points.length < 2) return;

  ctx.save();

  const renderContext = getShapeRenderContext();
  const style = freehand.style;
  const scale = renderContext.scale;
  const strokeWidth = resolveStrokeWidth(
    style,
    scale,
    renderContext.minStrokePx,
  );

  const pathMode = freehand.pathMode ?? "smooth";

  ctx.beginPath();
  // Smooth is the historical pen look; linear has a real corner at every vertex.
  // The hit test follows the same trace.
  traceFreehand(ctx, freehand);

  applyShapeShadow(ctx, style.shadow);

  // Fill (only if closed)
  if (freehand.closed && style.fill && style.fill !== "none") {
    ctx.fillStyle = style.fill;
    ctx.globalAlpha = style.fillOpacity ?? 1;
    if (style.blendMode) {
      ctx.globalCompositeOperation = mapBlendMode(style.blendMode);
    }
    ctx.fill();
  }

  // Stroke — round pen for smooth paths; miter joins suit sharp polylines
  // unless the author overrides via style.
  if (style.stroke && style.stroke !== "none" && strokeWidth > 0) {
    ctx.strokeStyle = style.stroke;
    ctx.globalAlpha = style.strokeOpacity ?? 1;
    applyStrokePaint(ctx, style, strokeWidth, scale, {
      lineCap: pathMode === "linear" ? "butt" : "round",
      lineJoin: pathMode === "linear" ? "miter" : "round",
    });
    ctx.stroke();
  }

  ctx.restore();
}
