import { BLUE, easeOut, grow, rgba, strokeOutline, type TargetAnimation } from "./draw";
import { isStill } from "./motion";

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
