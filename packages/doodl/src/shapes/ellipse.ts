import type { EllipseShape, ShapeDef, ShapeInit } from "../contracts";
import { defineShape } from "../kernel/define";

const stub = (): never => {
  throw new Error("v2 stub: implemented in Stage 1");
};

/** An ellipse. */
export const ellipseShape: ShapeDef<"ellipse", EllipseShape> = /* @__PURE__ */ defineShape<"ellipse", EllipseShape>({
  type: "ellipse",
  capabilities: { rotatable: true, resizable: true },
  getOBB: stub,
  getAABB: stub,
  hitTest: stub,
  applyTransform: stub,
  render: stub,
  toSVG: stub,
  // (not `stub`: a type predicate has to be written out)
  validate: (raw): raw is EllipseShape => {
    void raw;
    throw new Error("v2 stub: implemented in Stage 1");
  },
});

/** A new ellipse. */
export const createEllipse: (init: ShapeInit<EllipseShape>) => EllipseShape = stub;
