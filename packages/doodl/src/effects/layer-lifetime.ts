/**
 * The fade level of an activation layer (the spotlight's dim): one per type in
 * the render driver, not one per call.
 *
 * Each frame the driver gives the layer a target: 1 when the type has at least
 * one active shape (its run has started, has not ended, and its shape is still
 * there), else 0. The level moves toward the target at fixed rates in ms,
 * whatever the lengths of the runs: it fades in over 180 ms and out over
 * 360 ms. So it never jumps, joins and long or short runs change nothing about
 * the fades, and clearing the effects or removing every shape starts the
 * fade-out at once. While the target is 1 the cut-outs are exactly the active
 * shapes; during a fade-out they are the last active set minus removed shapes.
 * The layer is deleted when the level and the target are 0.
 * Pure functions of time, so they are tested without a canvas.
 */

/** Fade-in time in ms, from level 0 to 1. */
export const LAYER_FADE_IN_MS = 180;
/** Fade-out time in ms, from level 1 to 0. */
export const LAYER_FADE_OUT_MS = 360;

export interface LayerLevel {
  /** The fade level, 0..1, as of `time`. */
  level: number;
  /** When `level` was last brought up to date (`performance.now()` ms). */
  time: number;
  /** When the layer started. */
  startedAt: number;
  /**
   * Ids of the shapes that were active the last frame the target was 1. While
   * the layer fades out they stay cut out (minus any removed), so a shape does
   * not go dark under the dim as its run ends.
   */
  held: string[];
}

/**
 * A layer starting at `start` (the frame its first active shape was seen),
 * still at level 0 there.
 */
export function startLayer(start: number): LayerLevel {
  return { level: 0, time: start, startedAt: start, held: [] };
}

/**
 * Bring the level up to `now`, moving toward `target` (0 or 1) at the fade
 * rates, and return it. Time going backwards changes nothing.
 */
export function stepLayer(
  layer: LayerLevel,
  now: number,
  target: 0 | 1,
): number {
  const dt = Math.max(0, now - layer.time);
  layer.time = Math.max(layer.time, now);
  layer.level =
    target === 1
      ? Math.min(1, layer.level + dt / LAYER_FADE_IN_MS)
      : Math.max(0, layer.level - dt / LAYER_FADE_OUT_MS);
  if (layer.level < 1e-9) layer.level = 0;
  return layer.level;
}
