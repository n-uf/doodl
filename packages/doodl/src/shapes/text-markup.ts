import type { TextMarkupShape, ShapeDef, ShapeInit } from "../contracts";
import { defineShape } from "../kernel/define";

const stub = (): never => {
  throw new Error("v2 stub: implemented in Stage 1");
};

/** A highlight, underline, strikeout or squiggly line on the text of a page. */
export const textMarkupShape: ShapeDef<"text-markup", TextMarkupShape> = /* @__PURE__ */ defineShape<"text-markup", TextMarkupShape>({
  type: "text-markup",
  capabilities: { rotatable: false, resizable: false },
  getOBB: stub,
  getAABB: stub,
  hitTest: stub,
  applyTransform: stub,
  render: stub,
  toSVG: stub,
  // (not `stub`: a type predicate has to be written out)
  validate: (raw): raw is TextMarkupShape => {
    void raw;
    throw new Error("v2 stub: implemented in Stage 1");
  },
});

/** A new text markup. */
export const createTextMarkup: (init: ShapeInit<TextMarkupShape>) => TextMarkupShape = stub;
