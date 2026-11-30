/**
 * The lifetime of an activation layer (the spotlight's dim): one per type in
 * the render driver, not one per call.
 *
 * It starts when the first run of its type starts and fades in over the first
 * 15 % of that run. While any run of the type is active it holds; its end
 * moves to the latest active run's end as runs join. It fades out over 30 % of
 * the first run's length, ending at the last run's end, and is gone when its
 * level reaches 0. For one run that is exactly an envelope of 15 % in, hold,
 * 30 % out.
 *
 * The level is piecewise linear and continuous: when a run joins mid-fade the
 * layer re-anchors at its current level and rises again at the fade-in slope,
 * so the level never jumps and never changes faster than the fades allow.
 * Pure functions of time, so they are tested without a canvas.
 */

/** Fade-in as a fraction of the first run's length. */
export const LAYER_FADE_IN = 0.15;
/** Fade-out as a fraction of the first run's length. */
export const LAYER_FADE_OUT = 0.3;

export interface LayerLifetime {
  /** When the layer started (`performance.now()` ms). */
  start: number;
  /** When the latest active run ends. The fade-out is timed to finish here. */
  end: number;
  /** Fade-in and fade-out lengths in ms, fixed by the first run. */
  fadeIn: number;
  fadeOut: number;
  /** The level `anchorLevel` was (re)set at `anchorTime`; the line starts there. */
  anchorTime: number;
  anchorLevel: number;
}

/** A layer starting at `start` for a first run ending at `end`. */
export function startLayer(start: number, end: number): LayerLifetime {
  const length = Math.max(1, end - start);
  return {
    start,
    end,
    fadeIn: LAYER_FADE_IN * length,
    fadeOut: LAYER_FADE_OUT * length,
    anchorTime: start,
    anchorLevel: 0,
  };
}

/** The layer's level, 0..1, at `now`. */
export function layerLevel(layer: LayerLifetime, now: number): number {
  const rise = (t: number): number =>
    Math.min(
      1,
      layer.anchorLevel + Math.max(0, t - layer.anchorTime) / layer.fadeIn,
    );
  const holdEnd = layer.end - layer.fadeOut;
  if (now <= holdEnd) return rise(now);
  // Falling: from the level reached at the start of the fall.
  const fallStart = Math.max(holdEnd, layer.anchorTime);
  const level = rise(fallStart) - Math.max(0, now - fallStart) / layer.fadeOut;
  return level > 1e-9 ? level : 0;
}

/**
 * A run ending at `end` is active at `now`. A later end moves the layer's end
 * out and re-anchors it at its current level, so the level stays continuous.
 */
export function extendLayer(
  layer: LayerLifetime,
  now: number,
  end: number,
): void {
  if (end <= layer.end) return;
  layer.anchorLevel = layerLevel(layer, now);
  layer.anchorTime = now;
  layer.end = end;
}

/** The layer is over: past its end with the level back at 0. */
export function layerSettled(layer: LayerLifetime, now: number): boolean {
  return now >= layer.end && layerLevel(layer, now) === 0;
}

/** The largest change of level per ms: the steeper of the two fades. */
export function layerMaxSlope(layer: LayerLifetime): number {
  return Math.max(1 / layer.fadeIn, 1 / layer.fadeOut);
}
