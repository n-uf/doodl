import type { OrientedBox, RectShape, ShapeDef, ShapeInit } from "../contracts";
import { defineShape } from "../kernel/define";
import { boxReach, hitBox, paintBox, transformBox } from "./common/box";
import { isShape, makeShape } from "./common/fields";
import { paintedBounds, type View } from "./common/paint";
import { svgOf } from "./common/svg";

const boxOf = ({ x, y, width, height, rotation = 0 }: RectShape): OrientedBox => ({
  cx: x + width / 2,
  cy: y + height / 2,
  width: Math.abs(width),
  height: Math.abs(height),
  rotation,
});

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

/** A rectangle. */
export const rectShape: ShapeDef<"rect", RectShape> = /* @__PURE__ */ defineShape<"rect", RectShape>({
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
  render,
  toSVG: (shape, svg) => svgOf(render, shape, svg),
  validate: (raw): raw is RectShape => isShape<RectShape>(raw, "rect", ["x", "y", "width", "height"]),
});

/** A new rectangle. */
export const createRect: (init: ShapeInit<RectShape>) => RectShape = (init) => makeShape("rect", init);
