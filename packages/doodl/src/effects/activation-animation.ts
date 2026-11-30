/**
 * Activation-frame animations for `Doodl.ping()`.
 *
 * Built-in presets render on the canvas over a shape's bounds.
 * Custom strategies can be registered by name via
 * `registerActivationAnimation()`.
 */

export type BuiltinActivationAnimation =
  | "ping"
  | "locateFlash"
  | "pulse"
  | "ring"
  | "halo"
  | "spotlight"
  | "sweep";

/** Preset name or a custom registered strategy id. */
export type ActivationAnimationType = BuiltinActivationAnimation | (string & {});

export interface ActivationAnimationFrame {
  /** Progress 0..1 within the effect duration. */
  t: number;
  /** Shape bounds in logical (unscaled) canvas units. */
  x: number;
  y: number;
  width: number;
  height: number;
  color: [number, number, number];
  /**
   * Optional second colour (`PingOptions.fill`) for tints and glows.
   * Presets that use it fall back to `color`.
   */
  fill?: [number, number, number];
  /** Current render scale (CSS px per logical unit). */
  scale: number;
}

export type ActivationAnimationRenderer = (
  ctx: CanvasRenderingContext2D,
  frame: ActivationAnimationFrame,
) => void;

/** Bounds of one shape taking part in a run, in logical canvas units. */
export interface ActivationLayerShape {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * What a layer renderer gets: one pass per frame for every active shape of
 * its type, whichever call started them.
 */
export interface ActivationLayerFrame {
  /**
   * The layer's fade level, 0..1. The layer has its own level per type: it
   * rises over 180 ms while the type has an active shape (its run started and
   * not ended, its shape still there) and falls over 360 ms when it has none,
   * whatever the runs' lengths. It never jumps, and clearing the effects or
   * removing every shape starts the fade-out at once. Scale your drawing by it.
   */
  level: number;
  /** Milliseconds since the layer started. */
  elapsed: number;
  /** Canvas size in logical units. */
  width: number;
  height: number;
  /** Current render scale (CSS px per logical unit). */
  scale: number;
  /**
   * The shapes to leave out of the layer: every active shape of the type, and
   * while the layer fades out the last active set minus removed shapes.
   */
  shapes: readonly ActivationLayerShape[];
}

/**
 * Draws at most once per frame per type, before the shapes' own renderers (for
 * example a dim layer with a hole per shape).
 */
export type ActivationLayerRenderer = (
  ctx: CanvasRenderingContext2D,
  layer: ActivationLayerFrame,
) => void;

const DEFAULT_RENDERERS = new Map<string, ActivationAnimationRenderer>();
const LAYER_RENDERERS = new Map<string, ActivationLayerRenderer>();

/**
 * Register or replace an activation animation strategy by name.
 * An optional `layer` renderer draws at most once per frame for all active
 * shapes of the type, before the per-shape `renderer` (the built-in
 * `"spotlight"` dims with it).
 */
export function registerActivationAnimation(
  type: string,
  renderer: ActivationAnimationRenderer,
  layer?: ActivationLayerRenderer,
): void {
  DEFAULT_RENDERERS.set(type, renderer);
  if (layer) LAYER_RENDERERS.set(type, layer);
  else LAYER_RENDERERS.delete(type);
}

/** The layer renderer registered with a type, if any. */
export function getActivationLayerRenderer(
  type: ActivationAnimationType,
): ActivationLayerRenderer | undefined {
  return LAYER_RENDERERS.get(type);
}

/** Resolve a renderer for a type; falls back to `"ping"` when unknown. */
export function getActivationAnimationRenderer(
  type: ActivationAnimationType,
): ActivationAnimationRenderer {
  return DEFAULT_RENDERERS.get(type) ?? DEFAULT_RENDERERS.get("ping")!;
}

/** Default duration (ms) when `PingOptions.duration` is omitted. */
export function defaultDurationForAnimation(
  type: ActivationAnimationType,
): number {
  if (type === "locateFlash") return 1100;
  if (type === "pulse") return 900;
  return 1200;
}

/** Default RGB when `PingOptions.color` is omitted. */
export function defaultColorForAnimation(
  type: ActivationAnimationType,
): [number, number, number] {
  // Pre-doodl console locate flash used rgba(122,165,248,…).
  if (type === "locateFlash") return [122, 165, 248];
  return [59, 130, 246];
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

/**
 * Border-trace comet (historical default `ping()` look).
 * Implemented in RenderDriver for the multi-pass trail; this stub is unused
 * when type === "ping" (driver keeps the specialized path).
 */
const renderPingStub: ActivationAnimationRenderer = () => {
  /* specialized in RenderDriver._renderBorderTrace */
};

/**
 * Pre-doodl console locate flash: CSS `element.animate` boxShadow
 *   0 0 0 7px rgba(122,165,248,0.55) → 0 0 0 2px rgba(122,165,248,0)
 * over 1100ms ease-out. Replicated as an outward stroke that shrinks + fades.
 */
const renderLocateFlash: ActivationAnimationRenderer = (ctx, frame) => {
  const { t, x, y, width, height, color, scale } = frame;
  const eased = easeOutCubic(t);
  const spreadPx = 7 - eased * 5; // 7 → 2
  const alpha = 0.55 * (1 - eased);
  if (alpha < 0.01) return;

  const [r, g, b] = color;
  const spread = spreadPx / scale;
  const half = spread / 2;

  ctx.save();
  ctx.strokeStyle = `rgba(${r},${g},${b},${alpha})`;
  ctx.lineWidth = spread;
  ctx.lineJoin = "round";
  ctx.strokeRect(x - half, y - half, width + spread, height + spread);
  ctx.restore();
};

/**
 * Soft expanding outline pulse — lighter alternative to the border-trace ping.
 */
const renderPulse: ActivationAnimationRenderer = (ctx, frame) => {
  const { t, x, y, width, height, color, scale } = frame;
  const eased = easeOutCubic(t);
  const pad = (3 + eased * 10) / scale;
  const alpha = 0.45 * (1 - eased);
  if (alpha < 0.01) return;

  const [r, g, b] = color;
  ctx.save();
  ctx.strokeStyle = `rgba(${r},${g},${b},${alpha})`;
  ctx.lineWidth = 2 / scale;
  ctx.shadowColor = `rgba(${r},${g},${b},${alpha * 0.5})`;
  ctx.shadowBlur = 8 / scale;
  ctx.strokeRect(x - pad, y - pad, width + pad * 2, height + pad * 2);
  ctx.restore();
};

/** Rises over the first `inEnd` of the run, falls over the last `1 - outStart`. */
function envelope(t: number, inEnd: number, outStart: number): number {
  return Math.min(1, t / inEnd) * Math.min(1, (1 - t) / (1 - outStart));
}

/**
 * Ring: a square outline draws itself clockwise from the top left corner
 * (first 35 %), holds, then fades (last 25 %).
 */
const renderRing: ActivationAnimationRenderer = (ctx, frame) => {
  const { t, x, y, width, height, color, scale } = frame;
  const pad = 3 / scale;
  const draw = easeOutCubic(Math.min(1, t / 0.35));
  const fade = t < 0.75 ? 1 : 1 - (t - 0.75) / 0.25;
  const bx = x - pad;
  const by = y - pad;
  const bw = width + pad * 2;
  const bh = height + pad * 2;
  const per = 2 * (bw + bh);
  if (fade <= 0.005) return;

  ctx.save();
  ctx.lineJoin = "miter";
  ctx.lineCap = "butt";
  ctx.lineWidth = 2 / scale;
  ctx.strokeStyle = `rgba(${color[0]},${color[1]},${color[2]},${0.95 * fade})`;
  if (draw < 1) ctx.setLineDash([per * draw, per * 2]);
  ctx.strokeRect(bx, by, bw, bh);
  ctx.restore();
};

/**
 * Halo: a soft halo grows from the shape's edge outwards (2 to 16 px) and
 * fades, once. The fill and glow take `frame.fill`, else the stroke colour.
 */
const renderHalo: ActivationAnimationRenderer = (ctx, frame) => {
  const { t, x, y, width, height, color, scale } = frame;
  const f = frame.fill ?? color;
  const e = easeOutCubic(t);
  const s = (2 + e * 14) / scale;
  const a = 0.5 * Math.pow(1 - t, 1.6);
  if (a < 0.01) return;

  ctx.save();
  ctx.fillStyle = `rgba(${f[0]},${f[1]},${f[2]},${a * 0.7})`;
  ctx.shadowColor = `rgba(${f[0]},${f[1]},${f[2]},${a})`;
  ctx.shadowBlur = 10 / scale;
  ctx.beginPath();
  ctx.rect(x - s, y - s, width + s * 2, height + s * 2);
  ctx.rect(x, y, width, height);
  ctx.fill("evenodd");
  ctx.strokeStyle = `rgba(${color[0]},${color[1]},${color[2]},${a * 1.4 > 1 ? 1 : a * 1.4})`;
  ctx.lineWidth = 1.5 / scale;
  ctx.shadowBlur = 0;
  ctx.strokeRect(x, y, width, height);
  ctx.restore();
};

/**
 * Spotlight, per shape: a thin outline that holds while the dim layer is on.
 * The dim itself is `renderSpotlightDim`, one pass for all shapes.
 */
const renderSpotlight: ActivationAnimationRenderer = (ctx, frame) => {
  const { x, y, width, height, color, scale } = frame;
  const a = envelope(frame.t, 0.2, 0.7) * 0.9;
  const pad = 2 / scale;
  if (a < 0.01) return;

  ctx.save();
  ctx.strokeStyle = `rgba(${color[0]},${color[1]},${color[2]},${a})`;
  ctx.lineWidth = 1.5 / scale;
  ctx.strokeRect(x - pad, y - pad, width + pad * 2, height + pad * 2);
  ctx.restore();
};

/**
 * The spotlight's dim layer: the canvas covered, each shape's bounds (padded
 * 4 px) cut out. Its alpha is the layer's fade level times 0.5.
 */
const renderSpotlightDim: ActivationLayerRenderer = (ctx, layer) => {
  const a = layer.level * 0.5;
  if (a < 0.01) return;
  const pad = 4 / layer.scale;

  ctx.save();
  ctx.fillStyle = `rgba(8,10,16,${a})`;
  ctx.beginPath();
  ctx.rect(0, 0, layer.width, layer.height);
  for (const s of layer.shapes) {
    ctx.rect(s.x - pad, s.y - pad, s.width + pad * 2, s.height + pad * 2);
  }
  ctx.fill("evenodd");
  ctx.restore();
};

/**
 * Sweep (underline sweep): a bar under the shape runs left to right (first
 * 55 %), holds, then fades (last 20 %).
 */
const renderSweep: ActivationAnimationRenderer = (ctx, frame) => {
  const { t, x, y, width, height, color, scale } = frame;
  const run = easeOutCubic(Math.min(1, t / 0.55));
  const fade = t < 0.8 ? 1 : 1 - (t - 0.8) / 0.2;
  if (fade <= 0.005) return;
  const h = 2.5 / scale;
  const by = y + height + 2 / scale;
  const w = width * run;

  ctx.save();
  ctx.fillStyle = `rgba(${color[0]},${color[1]},${color[2]},${0.95 * fade})`;
  ctx.fillRect(x, by, w, h);
  if (run < 1) {
    ctx.shadowColor = `rgba(${color[0]},${color[1]},${color[2]},${0.8 * fade})`;
    ctx.shadowBlur = 6 / scale;
    ctx.fillRect(x + w - 3 / scale, by - 0.5 / scale, 3 / scale, h + 1 / scale);
  }
  ctx.restore();
};

/**
 * The quieter version the other shapes get under `timing: "lead"`: a still
 * outline at low alpha, no motion, whatever the effect.
 */
export const renderQuietOutline: ActivationAnimationRenderer = (ctx, frame) => {
  const { x, y, width, height, color, scale } = frame;
  const a = 0.38 * envelope(frame.t, 0.12, 0.6);
  const pad = 3 / scale;
  if (a < 0.01) return;

  ctx.save();
  ctx.strokeStyle = `rgba(${color[0]},${color[1]},${color[2]},${a})`;
  ctx.lineWidth = 1.5 / scale;
  ctx.strokeRect(x - pad, y - pad, width + pad * 2, height + pad * 2);
  ctx.restore();
};

/**
 * Reduced motion: a held outline, no animation, whatever the effect. The
 * driver draws it for the whole duration of the ping.
 */
export const renderHeldOutline: ActivationAnimationRenderer = (ctx, frame) => {
  const { x, y, width, height, color, scale } = frame;
  const pad = 3 / scale;

  ctx.save();
  ctx.strokeStyle = `rgba(${color[0]},${color[1]},${color[2]},1)`;
  ctx.lineWidth = 2 / scale;
  ctx.strokeRect(x - pad, y - pad, width + pad * 2, height + pad * 2);
  ctx.restore();
};

registerActivationAnimation("ping", renderPingStub);
registerActivationAnimation("ring", renderRing);
registerActivationAnimation("halo", renderHalo);
registerActivationAnimation("spotlight", renderSpotlight, renderSpotlightDim);
registerActivationAnimation("sweep", renderSweep);
registerActivationAnimation("locateFlash", renderLocateFlash);
registerActivationAnimation("pulse", renderPulse);
