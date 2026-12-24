import type { LineShape, ShapeDef, ShapeInit } from "../contracts";
import { defineShape } from "../kernel/define";

const stub = (): never => {
  throw new Error("v2 stub: implemented in Stage 1");
};

/** A line, an arrow or a curve with one bend. Its handles are its ends and its middle. */
export const lineShape: ShapeDef<"line", LineShape> = /* @__PURE__ */ defineShape<"line", LineShape>({
  type: "line",
  capabilities: { rotatable: true, resizable: true, boxHandles: false },
  getOBB: stub,
  getAABB: stub,
  hitTest: stub,
  applyTransform: stub,
  render: stub,
  toSVG: stub,
  getHandles: stub,
  applyHandle: stub,
  // (not `stub`: a type predicate has to be written out)
  validate: (raw): raw is LineShape => {
    void raw;
    throw new Error("v2 stub: implemented in Stage 1");
  },
});

/** A new line. */
export const createLine: (init: ShapeInit<LineShape>) => LineShape = stub;
