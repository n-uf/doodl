import type { PolygonShape, ShapePainter } from "../../contracts";
import { paint } from "../common/paint";
import { boxOf, trace } from "./outline";

/** Paints a polygon. */
export const polygonPainter: ShapePainter<"polygon", PolygonShape> = {
  type: "polygon",
  render: (ctx, shape, view) =>
    paint(ctx, shape.style, view, boxOf(shape), (pen) => {
      pen.fill(trace(shape));
      pen.stroke(trace(shape));
    }),
};
