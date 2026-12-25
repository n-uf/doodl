import type { RectShape, ShapePainter } from "../../contracts";
import { paintBox } from "../common/box-paint";
import type { View } from "../common/metrics";
import { boxOf } from "./outline";

/** Paints it with its edges on whole device pixels, so they are sharp. A turned one has none to lie on. */
function render(ctx: CanvasRenderingContext2D, shape: RectShape, view: View): void {
  const { style, width, height, rotation } = shape;
  const pixels = rotation ? 0 : (view.scale ?? 0) * (view.dpr ?? 1);
  const snap = (edge: number): number => (pixels ? Math.round(edge * pixels) / pixels : edge);
  const x = snap(shape.x);
  const y = snap(shape.y);
  // (one that is thinner than a pixel keeps its size)
  const box = boxOf({ ...shape, x, y, width: snap(shape.x + width) - x || width, height: snap(shape.y + height) - y || height });
  paintBox(ctx, style, view, box, style.cornerRadius ?? 0);
}

/** Paints a rectangle. */
export const rectPainter: ShapePainter<"rect", RectShape> = { type: "rect", render };
