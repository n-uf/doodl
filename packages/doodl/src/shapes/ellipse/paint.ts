import type { EllipseShape, ShapePainter } from "../../contracts";
import { paintBox } from "../common/box-paint";
import { boxOf } from "./outline";

/** Paints an ellipse. */
export const ellipsePainter: ShapePainter<"ellipse", EllipseShape> = {
  type: "ellipse",
  render: (ctx, shape, view) => paintBox(ctx, shape.style, view, boxOf(shape), Infinity),
};
