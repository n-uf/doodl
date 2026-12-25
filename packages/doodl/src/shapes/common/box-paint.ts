/** How a rect and an ellipse are painted: they are a box, with a corner radius that tells which. */
import type { OrientedBox, ShapeStyle } from "../../contracts";
import { strokeShift, strokeWidthOf, unitOf, type View } from "./metrics";
import { paint, traceBox } from "./paint";

export function paintBox(ctx: CanvasRenderingContext2D, style: ShapeStyle, view: View, box: OrientedBox, cornerRadius: number): void {
  const radius = cornerRadius * unitOf(style, view);
  paint(
    ctx,
    style,
    view,
    box,
    (pen) => {
      pen.fill(traceBox(box, radius));
      pen.stroke(traceBox(box, radius, strokeShift(style, box, strokeWidthOf(style, view))));
    },
    radius
  );
}
