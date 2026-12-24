import type { EllipseShape, OrientedBox, ShapeDef, ShapeInit } from "../contracts";
import { hitBox, paintBox, strokeShift, transformBox } from "./common/box";
import { defineBuiltIn } from "./common/built-in";
import { isShape, makeShape } from "./common/fields";
import { paintedBounds, strokeWidthOf, type View } from "./common/paint";

const boxOf = ({ cx, cy, rx, ry, rotation = 0 }: EllipseShape): OrientedBox => ({
  cx,
  cy,
  width: 2 * Math.abs(rx),
  height: 2 * Math.abs(ry),
  rotation,
});

const render = (ctx: CanvasRenderingContext2D, shape: EllipseShape, view: View): void =>
  paintBox(ctx, shape.style, view, boxOf(shape), Infinity);

/** An ellipse. */
export const ellipseShape: ShapeDef<"ellipse", EllipseShape> = /* @__PURE__ */ defineBuiltIn<"ellipse", EllipseShape>({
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
  render,
  validate: (raw): raw is EllipseShape => isShape<EllipseShape>(raw, "ellipse", ["cx", "cy", "rx", "ry"]),
});

/** A new ellipse. */
export const createEllipse: (init: ShapeInit<EllipseShape>) => EllipseShape = (init) => makeShape("ellipse", init);
