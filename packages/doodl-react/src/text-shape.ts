/**
 * The text shapes the inline editor makes and changes, and their place on the page.
 */

import { resolveBehavior, type BaseShape, type DoodlDocument, type PageId, type Point, type ShapeStyle, type TextMeasurer, type TextStyle } from "@n-uf/doodl";
import { createText, type TextShape } from "@n-uf/doodl/shapes";

const isPainted = (color: string | undefined): color is string => !!color && color !== "none";

/** The style of new text: in the text style's colour, else in the drawing's fill, else black, and never outlined. */
export function newTextShapeStyle({ color, opacity }: Pick<TextStyle, "color" | "opacity">, { fill }: ShapeStyle): ShapeStyle {
  return { fill: color ?? (isPainted(fill) ? fill : "#000000"), fillOpacity: opacity, stroke: "none", strokeWidth: 0 };
}

/** New text at a point, in a text style. */
export function createStyledText(text: string, { x, y }: Point, textStyle: TextStyle, drawingStyle: ShapeStyle): TextShape {
  const { fontFamily, fontSize, fontWeight, fontStyle, textAlign } = textStyle;
  return createText({
    text,
    x,
    y,
    fontSize,
    fontFamily,
    textAlign,
    // (what is normal is left out of the saved drawing)
    ...(fontWeight !== "normal" && { fontWeight }),
    ...(fontStyle !== "normal" && { fontStyle }),
    style: newTextShapeStyle(textStyle, drawingStyle),
  });
}

/** The topmost text at a point that the user may change. */
export function findEditableText<TShape extends BaseShape>(
  doc: DoodlDocument<TShape>,
  pageId: PageId,
  point: Point,
  measure?: TextMeasurer
): TextShape | null {
  const texts = doc.getPageSnapshot(pageId).filter(isEditableText);
  return doc.schema.findTopmost(texts, point, { measure }) as BaseShape | null as TextShape | null;
}

/** Whether a shape is text the user may change. */
export function isEditableText(shape: BaseShape | undefined): boolean {
  return shape?.type === "text" && !shape.locked && !shape.hidden && resolveBehavior(shape.behavior).editable;
}

/** Measures with the browser's fonts. `undefined` where there is no canvas to do it with. */
export function createMeasurer(page: Document): TextMeasurer | undefined {
  const ctx = page.createElement("canvas").getContext("2d");
  if (!ctx) return undefined;
  return {
    measureWidth(text, font) {
      ctx.font = font;
      return ctx.measureText(text).width;
    },
  };
}

/** How far to move a stretch so it is between 0 and `size`. One that is too long begins at 0. */
const shift = (start: number, end: number, size: number): number =>
  start < 0 ? Math.min(-start, Math.max(size - end, 0)) : end > size ? Math.max(size - end, -start) : 0;

/** The shape, moved back onto its page where it reaches over the edge. On a page without a size it stays. */
export function keepOnPage<TShape extends BaseShape>(doc: DoodlDocument<TShape>, pageId: PageId, shape: TShape, measure?: TextMeasurer): TShape {
  const size = doc.getPageSize(pageId);
  if (!size) return shape;
  const { x, y, width, height } = doc.schema.bounds(shape, measure);
  const dx = shift(x, x + width, size.width);
  const dy = shift(y, y + height, size.height);
  return dx || dy ? doc.schema.transform(shape, { kind: "translate", dx, dy }, measure) : shape;
}
