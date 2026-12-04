/**
 * Remembered text widths for one canvas context.
 *
 * Hit tests, selection chrome and dirty rects all ask for a text shape's
 * width. A Doodl instance registers its context here; from then on a width
 * measured through that context is kept per shape object. Shapes are
 * immutable (`updateShape` makes a new object), so an entry goes stale only
 * when the shape is replaced, and a new object is measured afresh. The map
 * holds shapes weakly, so it has no size limit to tune and frees itself.
 * `clear()` starts a new map (a web font finished loading; the instance also
 * does it on `setShapes` and on loading a state, so a shape edited in place
 * and passed back is measured again). Replacing a shape is the normal path:
 * a shape edited in place elsewhere keeps its remembered width.
 *
 * A context that no instance registered is measured every time.
 */

import type { TextShape } from "./types";

type WidthMap = WeakMap<TextShape, number>;

const widthMaps = new WeakMap<object, WidthMap>();

export interface TextMeasureContext {
  /** The context to pass where text is measured (the one given) */
  ctx: CanvasRenderingContext2D;
  /** Forget every remembered width */
  clear(): void;
}

/** Start remembering text widths measured through `ctx` */
export function createTextMeasureContext(
  ctx: CanvasRenderingContext2D
): TextMeasureContext {
  widthMaps.set(ctx, new WeakMap());
  return { ctx, clear: () => widthMaps.set(ctx, new WeakMap()) };
}

/**
 * The remembered width of `text` on `ctx`, else `measure()`'s result, which is
 * remembered when it is a usable width.
 */
export function cachedTextWidth(
  text: TextShape,
  ctx: object,
  measure: () => number
): number {
  const widths = widthMaps.get(ctx);
  const hit = widths?.get(text);
  if (hit !== undefined) return hit;
  const width = measure();
  if (widths && Number.isFinite(width) && width > 0) widths.set(text, width);
  return width;
}
