import type { BaseShape, ExportTarget, Schema, SvgExportOptions } from "../contracts";

/** The drawing as an SVG file's text. Needs no DOM. */
export const toSVG: <TShape extends BaseShape>(
  target: ExportTarget<TShape>,
  schema: Schema<TShape>,
  options?: SvgExportOptions
) => string = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
