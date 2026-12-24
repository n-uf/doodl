import type { ShapeId } from "../contracts";

/** A new shape id. Ids made later compare greater, also within one millisecond. */
export const generateShapeId: () => ShapeId = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
