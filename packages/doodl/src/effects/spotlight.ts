import type { EffectAnimation, EffectLayerItem } from "../contracts";
import { BLUE, grow, rgba } from "./draw";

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
