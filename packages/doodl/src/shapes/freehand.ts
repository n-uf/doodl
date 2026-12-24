import type { FreehandShape, ShapeDef, ShapeInit } from "../contracts";
import { defineShape } from "../kernel/define";

const stub = (): never => {
  throw new Error("v2 stub: implemented in Stage 1");
};

/** A stroke of a pen, as wide as it was pressed where the pen says so. */
export const freehandShape: ShapeDef<"freehand", FreehandShape> = /* @__PURE__ */ defineShape<"freehand", FreehandShape>({
  type: "freehand",
  capabilities: { rotatable: true, resizable: true },
  getOBB: stub,
  getAABB: stub,
  hitTest: stub,
  applyTransform: stub,
  render: stub,
  toSVG: stub,
  // (not `stub`: a type predicate has to be written out)
  validate: (raw): raw is FreehandShape => {
    void raw;
    throw new Error("v2 stub: implemented in Stage 1");
  },
});

/** A new stroke. */
export const createFreehand: (init: ShapeInit<FreehandShape>) => FreehandShape = stub;
