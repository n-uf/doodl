/** What the built-in animations share. */
import type { Bounds, EffectAnimation, EffectFrame } from "../contracts";

export const BLUE = [59, 130, 246] as const;

export const rgba = (color: readonly number[], alpha: number): string => `rgba(${color.join()},${alpha})`;
export const easeOut = (t: number): number => 1 - (1 - t) ** 3;

/** The built-in ones that paint target by target say all of it themselves. */
export type TargetAnimation = EffectAnimation & Required<Pick<EffectAnimation, "duration" | "color" | "render">>;

export const grow = ({ x, y, width, height }: Bounds, by: number): Bounds => ({ x: x - by, y: y - by, width: width + 2 * by, height: height + 2 * by });

/** The outline of a shape's bounds, `gap` and `width` in CSS pixels. */
export function strokeOutline(ctx: CanvasRenderingContext2D, { bounds, color, scale }: EffectFrame, gap: number, width: number, alpha: number, blur = 0): void {
  const box = grow(bounds, gap / scale);
  ctx.strokeStyle = rgba(color, alpha);
  ctx.lineWidth = width / scale;
  ctx.lineJoin = "round";
  ctx.shadowColor = rgba(color, alpha / 2);
  // (the canvas does not scale a shadow)
  ctx.shadowBlur = blur;
  ctx.strokeRect(box.x, box.y, box.width, box.height);
}
