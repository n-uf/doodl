import type { RectShape, ShapeModel } from "../../contracts";
import { boxReach, hitBox, transformBox } from "../common/box-geometry";
import { isShape } from "../common/fields";
import { paintedBounds } from "../common/metrics";
import { boxOf } from "./outline";

/** A rectangle, without how it is painted. */
export const rectModel: ShapeModel<"rect", RectShape> = {
  type: "rect",
  capabilities: { rotatable: true, resizable: true },
  getOBB: boxOf,
  getAABB(shape) {
    const box = boxOf(shape);
    return paintedBounds(shape.style, box, boxReach(shape.style, box));
  },
  hitTest: (shape, point, tolerance) => hitBox(shape.style, boxOf(shape), point, tolerance),
  applyTransform(shape, op) {
    if (op.kind === "translate") return { ...shape, x: shape.x + op.dx, y: shape.y + op.dy };
    const { cx, cy, width, height, rotation } = transformBox(boxOf(shape), op);
    return { ...shape, x: cx - width / 2, y: cy - height / 2, width, height, rotation };
  },
  validate: (raw): raw is RectShape => isShape<RectShape>(raw, "rect", ["x", "y", "width", "height"]),
};
