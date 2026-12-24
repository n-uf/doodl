import type { Bounds, EffectAnimation, EffectFrame, EffectLayerItem, Point } from "../contracts";

const BLUE = [59, 130, 246] as const;

const rgba = (color: readonly number[], alpha: number): string => `rgba(${color.join()},${alpha})`;
const easeOut = (t: number): number => 1 - (1 - t) ** 3;

/** The built-in ones that paint target by target say all of it themselves. */
type TargetAnimation = EffectAnimation & Required<Pick<EffectAnimation, "duration" | "color" | "render">>;

/** The person asked for less motion, or the caller for them: then an outline stands still and only fades. */
export const isStill = (asked?: { readonly reducedMotion?: boolean }): boolean =>
  asked?.reducedMotion ?? globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

const grow = ({ x, y, width, height }: Bounds, by: number): Bounds => ({ x: x - by, y: y - by, width: width + 2 * by, height: height + 2 * by });

/** The outline of a shape's bounds, `gap` and `width` in CSS pixels. */
function strokeOutline(ctx: CanvasRenderingContext2D, { bounds, color, scale }: EffectFrame, gap: number, width: number, alpha: number, blur = 0): void {
  const box = grow(bounds, gap / scale);
  ctx.strokeStyle = rgba(color, alpha);
  ctx.lineWidth = width / scale;
  ctx.lineJoin = "round";
  ctx.shadowColor = rgba(color, alpha / 2);
  // (the canvas does not scale a shadow)
  ctx.shadowBlur = blur;
  ctx.strokeRect(box.x, box.y, box.width, box.height);
}

/** The point at a way along the edge of a box, clockwise from its top left corner. */
function pointOnEdge({ x, y, width, height }: Bounds, way: number): Point {
  let rest = way % (2 * (width + height));
  if (rest < width) return { x: x + rest, y };
  rest -= width;
  if (rest < height) return { x: x + width, y: y + rest };
  rest -= height;
  if (rest < width) return { x: x + width - rest, y: y + height };
  return { x, y: y + height - (rest - width) };
}

/** Rounds the shape goes, and the longest tail as a part of one round. */
const LAPS = 1.5;
const TAIL = 0.4;
/** The tail is painted in this many pieces, fainter and thinner to its end. */
const PIECES = 30;
const POINTS_PER_PIECE = 4;

/** A light runs around the shape. */
export const ping: TargetAnimation = {
  duration: 1200,
  color: BLUE,
  render(ctx, frame) {
    const { t, bounds, color, scale } = frame;
    if (isStill(frame)) return strokeOutline(ctx, frame, 3, 2, 0.8 * (1 - t));
    const box = grow(bounds, 3 / scale);
    const round = 2 * (box.width + box.height);
    const head = (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2) * LAPS * round;
    // At the end the tail runs into the head, and the light goes out.
    const left = 1 - t ** 3;
    const tail = Math.max(0, head - TAIL * round * left);
    const light = Math.min(1, t / 0.06, left / 0.08);
    const count = PIECES * POINTS_PER_PIECE;
    const points = Array.from({ length: count + 1 }, (_, i) => pointOnEdge(box, tail + ((head - tail) * i) / count));
    const strokePoints = (from: number, to: number): void => {
      ctx.beginPath();
      for (const { x, y } of points.slice(from, to + 1)) ctx.lineTo(x, y);
      ctx.stroke();
    };
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.lineWidth = 5 / scale;
    ctx.strokeStyle = rgba(color, light * 0.15);
    ctx.shadowColor = rgba(color, light * 0.3);
    ctx.shadowBlur = 12;
    strokePoints(0, count);
    for (let piece = 0; piece < PIECES; piece++) {
      const near = (piece / PIECES) ** 3;
      const alpha = light * (0.12 + near * 0.88);
      ctx.lineWidth = (1.2 + near * 1.3) / scale;
      ctx.strokeStyle = rgba(color, alpha);
      ctx.shadowColor = rgba(color, alpha * 0.6);
      ctx.shadowBlur = 2 + near * 6;
      strokePoints(piece * POINTS_PER_PIECE, (piece + 1) * POINTS_PER_PIECE);
    }
    const { x, y } = points[count]!;
    const [r, g, b] = color;
    ctx.fillStyle = rgba([Math.min(255, r + 80), Math.min(255, g + 60), Math.min(255, b + 40)], light);
    ctx.shadowColor = rgba(color, light * 0.8);
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(x, y, 2.2 / scale, 0, 2 * Math.PI);
    ctx.fill();
  },
};

/** A glow close around the shape, thick at first, that thins out and fades. */
export const locateFlash: TargetAnimation = {
  duration: 1100,
  color: [122, 165, 248],
  render(ctx, frame) {
    const eased = easeOut(frame.t);
    const width = isStill(frame) ? 4 : 7 - 5 * eased;
    strokeOutline(ctx, frame, width / 2, width, 0.55 * (1 - eased));
  },
};

/** A soft outline widens. */
export const pulse: TargetAnimation = {
  duration: 900,
  color: BLUE,
  render(ctx, frame) {
    const eased = easeOut(frame.t);
    strokeOutline(ctx, frame, isStill(frame) ? 3 : 3 + 10 * eased, 2, 0.45 * (1 - eased), 8);
  },
};

/** The shape lies on a soft tint with a crisp ring around it, which widens a little while both fade. */
export const halo: TargetAnimation = {
  duration: 1400,
  color: BLUE,
  render(ctx, frame) {
    const { t, bounds, color, fill = color.map((part) => (part + 255) >> 1), scale } = frame;
    const light = (1 - t) ** 2;
    const gap = isStill(frame) ? 3 : 3 + 3 * easeOut(t);
    const box = grow(bounds, gap / scale);
    ctx.fillStyle = rgba(fill, 0.4 * light);
    ctx.fillRect(box.x, box.y, box.width, box.height);
    strokeOutline(ctx, frame, gap, 2, 0.9 * light);
  },
};

/** How dark the page gets, and how long that takes, in milliseconds. */
const DIM = 0.45;
const DIM_TIME = 240;

/** What `spotlight` keeps from frame to frame. */
interface Veil {
  dimAlpha?: number;
  /** By target: 1 shows it all, at 0 it is as dark as the page. */
  holes?: Map<string, EffectLayerItem & { readonly open: number }>;
}

/**
 * The page gets dark but for the targets, all of them at once. It is one veil however many there are and whenever they
 * were pinged, so nothing gets darker than that; and it comes and goes slowly, as does each hole in it.
 */
export const spotlight: EffectAnimation = {
  duration: 1800,
  color: BLUE,
  renderLayer(ctx, { items, pageSize: { width, height }, scale, dt, state }) {
    const veil: Veil = state;
    const step = dt / DIM_TIME;
    const { dimAlpha: was = 0, holes: before = new Map() as NonNullable<Veil["holes"]> } = veil;
    const dimAlpha = (veil.dimAlpha = Math.max(was - step * DIM, Math.min(was + step * DIM, items.length && DIM)));
    // (one that opens while the page is dark already begins as dark as the page)
    const holes = (veil.holes = new Map(
      items.map((item) => [item.targetKey, { ...item, open: Math.min(1, (before.get(item.targetKey)?.open ?? 1 - was / DIM) + step) }])
    ));
    for (const [key, hole] of before) {
      // (the last ones do not close: the whole veil goes)
      const open = items.length ? hole.open - step : hole.open;
      if (open > 0 && !holes.has(key)) holes.set(key, { ...hole, open });
    }
    ctx.lineWidth = 4 / scale;
    // Each is taken out on its own: in one path, two that overlap would be dark where they do. First those that are open, so
    // that one that is half dark does not lie on them.
    for (const { bounds, color, t, open } of [...holes.values()].sort((a, b) => b.open - a.open)) {
      const box = grow(bounds, 4 / scale);
      ctx.beginPath();
      ctx.roundRect(box.x, box.y, box.width, box.height, 4 / scale);
      ctx.fillStyle = rgba([0, 0, 0], dimAlpha * (1 - open));
      ctx.fill();
      // (the outer half of the line is under the veil)
      ctx.strokeStyle = rgba(color, (Math.min(open, 4 - 4 * t) * dimAlpha) / DIM);
      ctx.stroke();
      ctx.rect(0, 0, width, height);
      ctx.clip("evenodd");
    }
    ctx.fillStyle = rgba([0, 0, 0], dimAlpha);
    ctx.fillRect(0, 0, width, height);
    return dimAlpha > 0.001;
  },
};
