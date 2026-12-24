import type { BaseShape, ShapeDef, ToolDef, ToolId } from "../contracts";

/**
 * Gives a shape definition its types. It returns what it is given and does nothing else. In a library
 * mark the call as pure (`@__PURE__`), so that a definition nobody uses drops out of a bundle.
 */
export function defineShape<TType extends string, TShape extends BaseShape<TType>>(
  def: ShapeDef<TType, TShape>
): ShapeDef<TType, TShape> {
  return def;
}

/** Gives a tool definition its types, as `defineShape` does for a shape. */
export function defineTool<TId extends ToolId>(def: ToolDef<TId>): ToolDef<TId> {
  return def;
}
