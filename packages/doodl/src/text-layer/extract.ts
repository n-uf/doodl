// On its own on purpose: doodl-notes takes this file and the index, and nothing of search, binding or markup.
import type { BaseShape, Bounds, ExtractTextOptions, OrientedBox, Schema, ShapeDef, TextLayerIndex } from "../contracts";

/** The text under a box. */
export const extractTextInBounds: (index: TextLayerIndex, box: Bounds | OrientedBox, options?: ExtractTextOptions) => string = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};

/** The text under a shape, by the shape's own outline. It takes the shape's definition, or a schema that has it. */
export const extractTextInShape: <TShape extends BaseShape>(
  index: TextLayerIndex,
  shape: TShape,
  def: Schema<TShape> | ShapeDef<TShape["type"], TShape & BaseShape<TShape["type"]>>,
  options?: ExtractTextOptions
) => string = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
