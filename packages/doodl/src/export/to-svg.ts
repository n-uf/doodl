import type { AnyShapeDef, BaseShape, ExportTarget, Schema, SvgExportOptions, SvgRenderContext } from "../contracts";
import { SVG_PAINT, type SvgPaint } from "../shapes/common/built-in";
import { svgOf } from "./svg-canvas";
import { resolveTarget } from "./target";

const ENTITIES: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escape = (value: string): string => value.replace(/[&<>"']/g, (char) => ENTITIES[char]!);

/**
 * How a shape is written: by its own `toSVG`, or a built-in one by what it paints. `undefined`: it has no SVG. That
 * goes for a copy of a built-in definition too that says `toSVG: undefined`.
 */
function writerOf(def: AnyShapeDef | undefined): ((shape: BaseShape, context: SvgRenderContext) => string) | undefined {
  if (!def || "toSVG" in def) return def?.toSVG && ((shape, context) => def.toSVG!(shape, context));
  const { [SVG_PAINT]: paint } = def as { readonly [SVG_PAINT]?: SvgPaint<BaseShape> };
  if (!paint) return undefined;
  return (shape, context) => {
    try {
      return svgOf(paint, shape, context);
    } catch (error) {
      // A marker of the host's can use more of a canvas than an SVG has (a gradient, a picture): then it is the crisp box.
      if (!context.markupRenderer) throw error;
      return svgOf(paint, shape, { ...context, markupRenderer: undefined });
    }
  };
}

/** The drawing as an SVG file's text. Needs no DOM. */
export const toSVG = <TShape extends BaseShape>(target: ExportTarget<TShape>, schema: Schema<TShape>, options: SvgExportOptions = {}): string => {
  const { backgroundColor, measure } = options;
  const { shapes, bounds, config } = resolveTarget(target, schema, options, measure, (shape) => !!writerOf(schema.getDef(shape.type)));
  let count = 0;
  const context: SvgRenderContext = { ...config, measure, uniqueId: (prefix) => `${prefix}-${++count}` };
  const { x, y, width, height } = bounds;
  const background = backgroundColor ? `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${escape(backgroundColor)}"/>` : "";
  const content = shapes.map((shape) => writerOf(schema.getDef(shape.type))!(shape, context)).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${x} ${y} ${width} ${height}">${background}${content}</svg>`;
};
