import type { RectShape, ShapeDef, ShapeInit } from "../contracts";
import { defineShape } from "../kernel/define";

const stub = (): never => {
  throw new Error("v2 stub: implemented in Stage 1");
};

/** A rectangle. */
export const rectShape: ShapeDef<"rect", RectShape> = /* @__PURE__ */ defineShape<"rect", RectShape>({
  type: "rect",
  capabilities: { rotatable: true, resizable: true },
  getOBB: stub,
  getAABB: stub,
  hitTest: stub,
  applyTransform: stub,
  render: stub,
  toSVG: stub,
  // (not `stub`: a type predicate has to be written out)
  validate: (raw): raw is RectShape => {
    void raw;
    throw new Error("v2 stub: implemented in Stage 1");
  },
});

/** A new rectangle. */
export const createRect: (init: ShapeInit<RectShape>) => RectShape = stub;
