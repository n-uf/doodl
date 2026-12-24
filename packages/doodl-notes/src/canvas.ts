/** A canvas as large as a few marks. */

import type { NoteBox } from "./notes";

/** Browsers cap a canvas; stay well under the common 16k limit. */
const MAX_BUFFER = 8192;

/**
 * Size a canvas to `bounds` (anchor px) shown at `scale`, in device pixels, and set it up to be painted in anchor px. Undefined
 * without a 2D context.
 */
export function fitCanvas(canvas: HTMLCanvasElement, bounds: NoteBox, scale: number, dpr: number): CanvasRenderingContext2D | undefined {
  const { x, y, width, height } = bounds;
  const k = Math.min(dpr * scale, MAX_BUFFER / Math.max(width, height, 1));
  canvas.width = Math.max(1, Math.round(width * k));
  canvas.height = Math.max(1, Math.round(height * k));
  canvas.style.width = `${width * scale}px`;
  canvas.style.height = `${height * scale}px`;
  const ctx = canvas.getContext("2d");
  ctx?.setTransform(k, 0, 0, k, -x * k, -y * k);
  return ctx ?? undefined;
}
