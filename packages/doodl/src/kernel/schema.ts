import type { AnyShapeDef, BaseShape, HitTestOptions, HitTestResult, Schema, ShapeOf } from "../contracts";
import { resolveBehavior, sortByTier } from "./behavior";
import { unionBounds } from "./geometry";

const MISS: HitTestResult = { hit: false };

const isPickable = (shape: BaseShape): boolean => !shape.hidden && resolveBehavior(shape.behavior).selectable;

/**
 * A schema of the given shape types. Two definitions of one type are an error.
 *
 * A shape of a type that is not in it is not painted and never hit; asking for its bounds or to
 * transform it throws.
 */
export function createSchema<const TDefs extends readonly AnyShapeDef[]>(defs: TDefs): Schema<ShapeOf<TDefs[number]>> {
  type TShape = ShapeOf<TDefs[number]>;
  const byType = new Map<string, AnyShapeDef>();
  for (const def of defs) {
    if (byType.has(def.type)) throw new Error(`doodl: two definitions of the shape type "${def.type}"`);
    byType.set(def.type, def);
  }
  const need = (type: string): AnyShapeDef => {
    const def = byType.get(type);
    if (!def) throw new Error(`doodl: the schema has no shape type "${type}"`);
    return def;
  };
  const bounds: Schema["bounds"] = (shape, measure) => need(shape.type).getAABB(shape, measure);
  const hitTest: Schema["hitTest"] = (shape, point, { tolerance = 0, measure, filter }: HitTestOptions = {}) =>
    filter && !filter(shape) ? MISS : (byType.get(shape.type)?.hitTest(shape, point, tolerance, measure) ?? MISS);

  return {
    defs,
    getDef: (type) => byType.get(type),
    render(ctx, shapes, { hidesIds, ...context } = {}) {
      for (const shape of sortByTier(shapes)) {
        const def = byType.get(shape.type);
        if (!def || shape.hidden || hidesIds?.has(shape.id)) continue;
        ctx.save();
        def.render(ctx, shape, { ...context, scale: context.scale ?? 1, styleMode: context.styleMode ?? resolveBehavior(shape.behavior).styleMode });
        ctx.restore();
      }
    },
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
    transform: <TOne extends TShape>(shape: TOne, op: Parameters<Schema["transform"]>[1], measure?: Parameters<Schema["transform"]>[2]) =>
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
