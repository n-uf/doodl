import type { BaseShape, ShapeDef, ShapeModel, ShapePainter } from "../../contracts";
import type { View } from "./metrics";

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

/**
 * `defineShape` for a built-in shape, from its two halves. (They are two arguments and not one `{ ...model, render }`:
 * esbuild keeps a spread among the arguments of a pure call, also when nobody uses the shape.)
 */
export const defineBuiltIn = <TType extends string, TShape extends BaseShape<TType>>(
  model: ShapeModel<TType, TShape>,
  { render }: ShapePainter<TType, TShape>
): ShapeDef<TType, TShape> => ({ ...model, render, [SVG_PAINT]: render }) as ShapeDef<TType, TShape>;
