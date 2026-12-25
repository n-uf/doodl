import type { BaseShape, ShapeDef, ShapeModel, ShapePainter, ToolDef, ToolId } from "../contracts";

/**
 * Gives a shape definition its types. It returns what it is given and does nothing else. In a library
 * mark the call as pure (`@__PURE__`), so that a definition nobody uses drops out of a bundle.
 */
export function defineShape<TType extends string, TShape extends BaseShape<TType>>(
  def: ShapeDef<TType, TShape>
): ShapeDef<TType, TShape> {
  return def;
}

/** Gives a shape model its types, as `defineShape` does for a whole shape. */
export function defineModel<TType extends string, TShape extends BaseShape<TType>>(model: ShapeModel<TType, TShape>): ShapeModel<TType, TShape> {
  return model;
}

/** Gives a shape painter its types, as `defineShape` does for a whole shape. */
export function definePainter<TType extends string, TShape extends BaseShape<TType>>(
  painter: ShapePainter<TType, TShape>
): ShapePainter<TType, TShape> {
  return painter;
}

/** Gives a tool definition its types, as `defineShape` does for a shape. */
export function defineTool<TId extends ToolId>(def: ToolDef<TId>): ToolDef<TId> {
  return def;
}
