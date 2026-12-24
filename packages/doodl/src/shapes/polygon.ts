import type { PolygonShape, ShapeDef, ShapeInit } from "../contracts";
import { defineShape } from "../kernel/define";

const stub = (): never => {
  throw new Error("v2 stub: implemented in Stage 1");
};

/** A closed polygon. Its vertices are its handles in vertex mode. */
export const polygonShape: ShapeDef<"polygon", PolygonShape> = /* @__PURE__ */ defineShape<"polygon", PolygonShape>({
  type: "polygon",
  capabilities: { rotatable: true, resizable: true, editModes: ["vertex"] },
  getOBB: stub,
  getAABB: stub,
  hitTest: stub,
  applyTransform: stub,
  render: stub,
  toSVG: stub,
  getHandles: stub,
  applyHandle: stub,
  deleteHandle: stub,
  // (not `stub`: a type predicate has to be written out)
  validate: (raw): raw is PolygonShape => {
    void raw;
    throw new Error("v2 stub: implemented in Stage 1");
  },
});

/** A new polygon. */
export const createPolygon: (init: ShapeInit<PolygonShape>) => PolygonShape = stub;
