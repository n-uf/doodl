import type { TextShape, ShapeDef, ShapeInit } from "../contracts";
import { defineShape } from "../kernel/define";

const stub = (): never => {
  throw new Error("v2 stub: implemented in Stage 1");
};

/** Text of one or more lines, with a box behind it if you like. */
export const textShape: ShapeDef<"text", TextShape> = /* @__PURE__ */ defineShape<"text", TextShape>({
  type: "text",
  capabilities: { rotatable: true, resizable: true, editModes: ["text"] },
  getOBB: stub,
  getAABB: stub,
  hitTest: stub,
  applyTransform: stub,
  render: stub,
  toSVG: stub,
  // (not `stub`: a type predicate has to be written out)
  validate: (raw): raw is TextShape => {
    void raw;
    throw new Error("v2 stub: implemented in Stage 1");
  },
});

/** A new text. */
export const createText: (init: ShapeInit<TextShape>) => TextShape = stub;
