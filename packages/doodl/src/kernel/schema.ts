import type { AnyShapeDef, Schema, ShapeOf } from "../contracts";
import { createModelSchema } from "./model-schema";
import { paintLoop } from "./paint-loop";

/**
 * A schema of the given shape types. Two definitions of one type are an error.
 *
 * A shape of a type that is not in it is not painted and never hit; asking for its bounds or to
 * transform it throws.
 */
export function createSchema<const TDefs extends readonly AnyShapeDef[]>(defs: TDefs): Schema<ShapeOf<TDefs[number]>> {
  const models = createModelSchema(defs);
  // (the models it was given are whole definitions)
  const getDef = models.getDef as Schema["getDef"];
  return { ...models, defs, getDef, render: (ctx, shapes, options) => paintLoop(ctx, shapes, getDef, options) };
}
