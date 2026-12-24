import type { BaseShape, BlobExportOptions, ExportTarget, Schema } from "../contracts";

/** The drawing as a picture file. Needs a canvas: a browser or a worker. */
export const toCanvasBlob: <TShape extends BaseShape>(
  target: ExportTarget<TShape>,
  schema: Schema<TShape>,
  options?: BlobExportOptions
) => Promise<Blob> = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
