import type { BaseShape, Bounds, PaintOptions, Schema, ShapeStyle } from "../contracts";
import { isPainted } from "../kernel/styles";
import { overlaps } from "./bounds";

/** CSS pixels any shape may reach past its bounds: a host's own can paint something of a fixed size on screen. */
const SCREEN_REACH = 64;

/**
 * How far a shape can reach past its bounds, in CSS pixels. Bounds know no scale, so they count every length of the
 * style as page units. These are CSS pixels: zoomed out they are longer on the page than the bounds say.
 */
function reachOf({ stroke, strokeWidth = 2, screenSpaceStroke, miterLimit = 10, outline, shadow }: ShapeStyle, minStrokePx = 0): number {
  const width = isPainted(stroke) && strokeWidth > 0 ? Math.max(screenSpaceStroke ? strokeWidth : 0, minStrokePx) : 0;
  // (a mitred corner goes out by the miter limit times half of the width, the head of an arrow by three widths)
  const line = width * Math.max(miterLimit / 2, 3);
  const ring = outline && screenSpaceStroke ? ((outline.offset ?? 0) + (outline.strokeWidth ?? 2)) * Math.SQRT2 : 0;
  // (a blur is gone within 1.5 times its size)
  const glow = outline?.glow ? (outline.glow.blur ?? 12) * 1.5 : 0;
  const { blur = 0, offsetX = 0, offsetY = 0 } = shadow ?? {};
  return SCREEN_REACH + Math.max(line, ring + glow) + blur * 1.5 + Math.max(Math.abs(offsetX), Math.abs(offsetY));
}

/** The shapes of the schema that can show in `clip`. One whose bounds are not finite is kept. (Internal.) */
export function cullShapes<TShape extends BaseShape>(
  schema: Schema<TShape>,
  shapes: readonly TShape[],
  clip: Bounds,
  { scale = 1, minStrokePx }: PaintOptions,
  boundsOf: (shape: TShape) => Bounds
): readonly TShape[] {
  return shapes.filter((shape) => {
    if (!schema.getDef(shape.type)) return false;
    const { x, y, width, height } = boundsOf(shape);
    const reach = reachOf(shape.style, minStrokePx) / scale;
    return !Number.isFinite(x + y + width + height + reach) || overlaps({ x: x - reach, y: y - reach, width: width + 2 * reach, height: height + 2 * reach }, clip);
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
  schema.render(ctx, clip ? cullShapes(schema, shapes, clip, look, (shape) => schema.bounds(shape, measure)) : shapes, look);
  ctx.restore();
}
