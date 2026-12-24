import type { AnyShapeDef, Schema, ShapeOf } from "../contracts";

/** A schema of the given shape types. Two definitions of one type are an error. */
export const createSchema: <const TDefs extends readonly AnyShapeDef[]>(defs: TDefs) => Schema<ShapeOf<TDefs[number]>> = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
