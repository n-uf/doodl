import { easeOut, strokeOutline, type TargetAnimation } from "./draw";
import { isStill } from "./motion";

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
