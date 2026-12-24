import type { BaseShape, BlobExportOptions, ExportTarget, Schema, TextMeasurer } from "../contracts";
import { resolveTarget } from "./target";

type Canvas = OffscreenCanvas | HTMLCanvasElement;
interface Surface {
  readonly canvas: Canvas;
  readonly ctx: CanvasRenderingContext2D;
}

/** A canvas that is nowhere on the page. The page's own kind is taken where the other one cannot paint in 2D. */
function createSurface(): Surface {
  const kinds: readonly (() => Canvas | null)[] = [
    () => (typeof OffscreenCanvas === "undefined" ? null : new OffscreenCanvas(1, 1)),
    () => (typeof document === "undefined" ? null : document.createElement("canvas")),
  ];
  for (const create of kinds) {
    const canvas = create();
    const ctx = canvas?.getContext("2d") as CanvasRenderingContext2D | null | undefined;
    if (canvas && ctx) return { canvas, ctx };
  }
  throw new Error("doodl: toCanvasBlob needs a canvas, in a browser or a worker");
}

/** Measures with the canvas that is painted on, so lines break as they do in a view. */
const createMeasurer = (ctx: CanvasRenderingContext2D): TextMeasurer => ({
  measureWidth(text, font) {
    const before = ctx.font;
    ctx.font = font;
    const { width } = ctx.measureText(text);
    ctx.font = before;
    return width;
  },
});

const encode = (canvas: Canvas, type: string, quality: number | undefined): Promise<Blob> =>
  "convertToBlob" in canvas
    ? canvas.convertToBlob({ type, quality })
    : new Promise((resolve, reject) =>
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("doodl: the browser could not make the picture, it may be too large"))), type, quality)
      );

/**
 * The drawing as a picture file. Needs a canvas: a browser or a worker. A browser that cannot write
 * `type` gives a PNG; the blob's own `type` says which it is.
 */
export const toCanvasBlob = async <TShape extends BaseShape>(
  target: ExportTarget<TShape>,
  schema: Schema<TShape>,
  options: BlobExportOptions = {}
): Promise<Blob> => {
  const { scale = 1, type = "image/png", quality } = options;
  // (JPEG has no transparency: what is not painted would be black)
  const backgroundColor = options.backgroundColor ?? (type === "image/jpeg" ? "#fff" : undefined);
  const { canvas, ctx } = createSurface();
  const measure = options.measure ?? createMeasurer(ctx);
  const { shapes, bounds, config } = resolveTarget(target, schema, options, measure);
  // (a part of a pixel counts as one, what comes from rounding does not; this also clears the context's state)
  const pixels = (length: number): number => Math.max(1, Math.ceil(length * scale - 1e-6));
  canvas.width = pixels(bounds.width);
  canvas.height = pixels(bounds.height);
  if (backgroundColor) {
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.setTransform(scale, 0, 0, scale, -bounds.x * scale, -bounds.y * scale);
  schema.render(ctx, shapes, { ...config, scale, measure });
  return encode(canvas, type, quality);
};
