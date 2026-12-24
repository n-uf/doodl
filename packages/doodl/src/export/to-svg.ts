import type { BaseShape, ExportTarget, Schema, SvgExportOptions, SvgRenderContext } from "../contracts";
import { resolveTarget } from "./target";

const ENTITIES: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escape = (value: string): string => value.replace(/[&<>"']/g, (char) => ENTITIES[char]!);

/** The drawing as an SVG file's text. Needs no DOM. */
export const toSVG = <TShape extends BaseShape>(target: ExportTarget<TShape>, schema: Schema<TShape>, options: SvgExportOptions = {}): string => {
  const { backgroundColor, measure } = options;
  const { shapes, bounds, config } = resolveTarget(target, schema, options, measure, (shape) => !!schema.getDef(shape.type)?.toSVG);
  let count = 0;
  const context: SvgRenderContext = { ...config, measure, uniqueId: (prefix) => `${prefix}-${++count}` };
  const { x, y, width, height } = bounds;
  const background = backgroundColor ? `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${escape(backgroundColor)}"/>` : "";
  const content = shapes.map((shape) => schema.getDef(shape.type)!.toSVG!(shape, context)).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${x} ${y} ${width} ${height}">${background}${content}</svg>`;
};
