import type { EllipseShape, ShapeModel } from "../../contracts";
import { hitBox, transformBox } from "../common/box-geometry";
import { isShape } from "../common/fields";
import { paintedBounds, strokeShift, strokeWidthOf } from "../common/metrics";
import { boxOf } from "./outline";

/** An ellipse, without how it is painted. */
export const ellipseModel: ShapeModel<"ellipse", EllipseShape> = {
  type: "ellipse",
  capabilities: { rotatable: true, resizable: true },
  getOBB: boxOf,
  getAABB(shape) {
    const box = boxOf(shape);
    const width = strokeWidthOf(shape.style);
    return paintedBounds(shape.style, box, width / 2, true, strokeShift(shape.style, box, width));
  },
  hitTest: (shape, point, tolerance) => hitBox(shape.style, boxOf(shape), point, tolerance, true),
  applyTransform(shape, op) {
    const { width, height, ...box } = transformBox(boxOf(shape), op);
    return { ...shape, ...box, rx: width / 2, ry: height / 2 };
  },
  validate: (raw): raw is EllipseShape => isShape<EllipseShape>(raw, "ellipse", ["cx", "cy", "rx", "ry"]),
};
