import { BLUE, easeOut, strokeOutline, type TargetAnimation } from "./draw";
import { isStill } from "./motion";

/** A soft outline widens. */
export const pulse: TargetAnimation = {
  duration: 900,
  color: BLUE,
  render(ctx, frame) {
    const eased = easeOut(frame.t);
    strokeOutline(ctx, frame, isStill(frame) ? 3 : 3 + 10 * eased, 2, 0.45 * (1 - eased), 8);
  },
};
