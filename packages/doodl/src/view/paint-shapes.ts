import type { BaseShape, Bounds, PaintOptions, Schema } from "../contracts";

/**
 * Paints shapes without a document or a view: a thumbnail, a server's canvas. Unlike `schema.render`
 * it sets up the canvas for `scale`, `offset` and `dpr`, and leaves out what is not in `clip`.
 */
export const paintShapes: <TShape extends BaseShape>(
  ctx: CanvasRenderingContext2D,
  schema: Schema<TShape>,
  shapes: readonly TShape[],
  options?: PaintOptions & { readonly offset?: { readonly x: number; readonly y: number }; readonly clip?: Bounds }
) => void = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
