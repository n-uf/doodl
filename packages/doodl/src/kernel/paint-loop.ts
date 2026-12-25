/** How a list of shapes gets on a canvas: the one way for `Schema.render`, `paintShapes` and a `ShapeRenderer`. (Internal.) */
import type { AnyShapePainter, BaseShape, PaintOptions, Point } from "../contracts";
import { resolveBehavior, sortByTier } from "./behavior";

/** Paints shapes in paint order, on a canvas in page units. One that is hidden, or has no painter, is passed over. */
export function paintLoop(
  ctx: CanvasRenderingContext2D,
  shapes: readonly BaseShape[],
  painterOf: (type: string) => AnyShapePainter | undefined,
  { hidesIds, ...context }: PaintOptions = {}
): void {
  for (const shape of sortByTier(shapes)) {
    const painter = painterOf(shape.type);
    if (!painter || shape.hidden || hidesIds?.has(shape.id)) continue;
    ctx.save();
    painter.render(ctx, shape, { ...context, scale: context.scale ?? 1, styleMode: context.styleMode ?? resolveBehavior(shape.behavior).styleMode });
    ctx.restore();
  }
}

/** Sets the canvas up in page units for `draw`, on top of what it is set to, and leaves it as it was. `offset` is in CSS pixels. */
export function paintInPage(ctx: CanvasRenderingContext2D, { scale = 1, dpr = 1 }: PaintOptions, offset: Point | undefined, draw: () => void): void {
  ctx.save();
  ctx.scale(dpr, dpr);
  if (offset) ctx.translate(offset.x, offset.y);
  ctx.scale(scale, scale);
  draw();
  ctx.restore();
}
