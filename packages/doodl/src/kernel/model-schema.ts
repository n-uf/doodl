import type { AnyShapeModel, BaseShape, HitTestOptions, HitTestResult, ModelSchema, ShapeOf } from "../contracts";
import { resolveBehavior, sortByTier } from "./behavior";
import { indexByType } from "./by-type";
import { unionBounds } from "./geometry";

const MISS: HitTestResult = { hit: false };

const isPickable = (shape: BaseShape): boolean => !shape.hidden && resolveBehavior(shape.behavior).selectable;

/**
 * A schema of the given shape models, for a document that is not shown: on a server, in a worker. Two models of one
 * type are an error.
 *
 * A shape of a type that is not in it is never hit; asking for its bounds or to transform it throws.
 */
export function createModelSchema<const TModels extends readonly AnyShapeModel[]>(defs: TModels): ModelSchema<ShapeOf<TModels[number]>> {
  type TShape = ShapeOf<TModels[number]>;
  const byType = indexByType<AnyShapeModel>(defs);
  const need = (type: string): AnyShapeModel => {
    const def = byType.get(type);
    if (!def) throw new Error(`doodl: the schema has no shape type "${type}"`);
    return def;
  };
  const bounds: ModelSchema["bounds"] = (shape, measure) => need(shape.type).getAABB(shape, measure);
  const hitTest: ModelSchema["hitTest"] = (shape, point, { tolerance = 0, measure, filter }: HitTestOptions = {}) =>
    filter && !filter(shape) ? MISS : (byType.get(shape.type)?.hitTest(shape, point, tolerance, measure) ?? MISS);

  return {
    defs,
    getDef: (type) => byType.get(type),
    bounds,
    combinedBounds: (shapes, measure) => unionBounds(shapes.map((shape) => bounds(shape, measure))),
    hitTest,
    findTopmost(shapes, point, options) {
      const pick = { ...options, filter: options?.filter ?? isPickable };
      return (
        sortByTier(shapes)
          .reverse()
          .find((shape) => hitTest(shape, point, pick).hit) ?? null
      );
    },
    transform: <TOne extends TShape>(shape: TOne, op: Parameters<ModelSchema["transform"]>[1], measure?: Parameters<ModelSchema["transform"]>[2]) =>
      need(shape.type).applyTransform(shape, op, measure) as TOne,
    validate(raw): raw is TShape {
      const shape = raw as Partial<BaseShape> | null | undefined;
      return (
        typeof shape?.id === "string" &&
        shape.id !== "" &&
        typeof shape.style === "object" &&
        shape.style !== null &&
        byType.get(shape.type as string)?.validate(raw) === true
      );
    },
  };
}
