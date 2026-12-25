/** Lengths of a style, for a model that measures a shape and a painter that paints it alike. No canvas is touched here. */
import type { Bounds, OrientedBox, ShapeRenderContext, ShapeStyle } from "../../contracts";
import { isPainted } from "../../kernel/styles";

export type PathSink = Pick<CanvasRenderingContext2D, "moveTo" | "lineTo" | "quadraticCurveTo" | "ellipse" | "closePath">;
/** Draws an outline, on a canvas or for whoever wants its points. */
export type Trace = (path: PathSink) => void;
export type View = Partial<ShapeRenderContext>;

/** Page units of one CSS pixel. */
const pixelOf = (view: View): number => 1 / (view.scale || 1);

/** Page units of one unit of the style's lengths. */
export const unitOf = (style: ShapeStyle, view: View = {}): number => (style.screenSpaceStroke ? pixelOf(view) : 1);

/** The width a stroke is painted with, in page units. 0: there is none. */
export function strokeWidthOf(style: ShapeStyle, view: View = {}): number {
  const { stroke, strokeWidth = 2 } = style;
  return isPainted(stroke) && strokeWidth > 0 ? Math.max(strokeWidth * unitOf(style, view), (view.minStrokePx ?? 0) * pixelOf(view)) : 0;
}

/** How far outside of a box's edge the middle of the stroke runs. An inner one goes no farther in than the middle of the box. */
export const strokeShift = ({ strokeAlign }: ShapeStyle, box: OrientedBox, width: number): number =>
  strokeAlign === "outside" ? width / 2 : strokeAlign === "inside" ? -Math.min(width, box.width, box.height) / 2 : 0;

/**
 * The bounds of what `paint` paints. `reach`: how far the shape's strokes go out of the box. For an ellipse
 * (`isRound`) that is from the middle of the stroke, which runs `shift` outside of the box.
 */
export function paintedBounds({ outline, shadow }: ShapeStyle, box: OrientedBox, reach: number, isRound = false, shift = 0): Bounds {
  // (a blur is gone within 1.5 times its size)
  const by = Math.max(
    reach,
    outline ? (outline.strokeWidth ?? 2) + (outline.offset ?? 0) + (outline.glow ? (outline.glow.blur ?? 12) * 1.5 : 0) - Math.min(shift, 0) : 0,
    0
  );
  const cos = Math.abs(Math.cos(box.rotation));
  const sin = Math.abs(Math.sin(box.rotation));
  const half = (a: number, b: number): number =>
    isRound && outline?.style !== "corner-bracket"
      ? Math.hypot((box.width / 2 + shift) * a, (box.height / 2 + shift) * b) + by
      : (box.width / 2 + shift + by) * a + (box.height / 2 + shift + by) * b;
  const w = half(cos, sin);
  const h = half(sin, cos);
  const { blur = 0, offsetX = 0, offsetY = 0 } = shadow ?? {};
  const left = Math.max(w, w + blur * 1.5 - offsetX);
  const top = Math.max(h, h + blur * 1.5 - offsetY);
  return {
    x: box.cx - left,
    y: box.cy - top,
    width: left + Math.max(w, w + blur * 1.5 + offsetX),
    height: top + Math.max(h, h + blur * 1.5 + offsetY),
  };
}
