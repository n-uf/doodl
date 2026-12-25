import type { BaseShape, ShapeDef } from "../../contracts";
import type { View } from "./paint";

/** Paints a shape with nothing but the calls that the canvas of `/export` can write down as SVG. */
export type SvgPaint<TShape extends BaseShape> = (ctx: CanvasRenderingContext2D, shape: TShape, view: View) => void;

/** That canvas. It writes down the calls that are made to it, so it takes no `Path2D`: nobody can read what is in one. */
export interface SvgCanvas extends CanvasRenderingContext2D {
  readonly isSvg: true;
}

/**
 * Where a built-in shape says that its `render` is such a one. So the shapes have an SVG and hold nothing of how it
 * is written: only a bundle with `toSVG` does. A shape of the host's says it with a `toSVG` of its own. (Internal.
 * Registered, so it is one symbol also where two copies of the package meet.)
 */
export const SVG_PAINT: unique symbol = /* @__PURE__ */ Symbol.for("doodl.svgPaint");

/** `defineShape` for a built-in shape. */
export const defineBuiltIn = <TType extends string, TShape extends BaseShape<TType>>(def: ShapeDef<TType, TShape>): ShapeDef<TType, TShape> =>
  ({ ...def, [SVG_PAINT]: def.render }) as ShapeDef<TType, TShape>;
