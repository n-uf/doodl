import type { BaseShape, Bounds, PaintOptions, Schema } from "../contracts";
import { overlaps } from "./bounds";

/** CSS pixels that a stroke of a fixed width on screen can reach past a shape's bounds. */
const SCREEN_REACH = 64;

/** The shapes of the schema that can show in `clip`. One whose bounds are not finite is kept. (Internal.) */
export function cullShapes<TShape extends BaseShape>(
  schema: Schema<TShape>,
  shapes: readonly TShape[],
  clip: Bounds,
  scale: number,
  boundsOf: (shape: TShape) => Bounds
): readonly TShape[] {
  const reach = SCREEN_REACH / scale;
  const area = { x: clip.x - reach, y: clip.y - reach, width: clip.width + 2 * reach, height: clip.height + 2 * reach };
  return shapes.filter((shape) => {
    if (!schema.getDef(shape.type)) return false;
    const bounds = boundsOf(shape);
    return !Number.isFinite(bounds.x + bounds.y + bounds.width + bounds.height) || overlaps(bounds, area);
  });
}

/**
 * Paints shapes without a document or a view: a thumbnail, a server's canvas. Unlike `schema.render`
 * it sets up the canvas for `scale`, `offset` and `dpr`, and leaves out what is not in `clip`.
 *
 * `offset` is in CSS pixels, `clip` in page units. What the canvas is set to already stays: the
 * drawing goes on top of its transform, and nothing is wiped.
 */
export function paintShapes<TShape extends BaseShape>(
  ctx: CanvasRenderingContext2D,
  schema: Schema<TShape>,
  shapes: readonly TShape[],
  options: PaintOptions & { readonly offset?: { readonly x: number; readonly y: number }; readonly clip?: Bounds } = {}
): void {
  const { offset, clip, ...look } = options;
  const { scale = 1, dpr = 1, measure } = look;
  ctx.save();
  ctx.scale(dpr, dpr);
  if (offset) ctx.translate(offset.x, offset.y);
  ctx.scale(scale, scale);
  schema.render(ctx, clip ? cullShapes(schema, shapes, clip, scale, (shape) => schema.bounds(shape, measure)) : shapes, look);
  ctx.restore();
}
