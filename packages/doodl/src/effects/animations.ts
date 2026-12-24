import type { EffectAnimation } from "../contracts";

const render = (): never => {
  throw new Error("v2 stub: implemented in Stage 1");
};

/** A light runs around the shape. */
export const ping: EffectAnimation = { duration: 1200, color: [59, 130, 246], render };

/** A glow spreads from the shape and fades. */
export const locateFlash: EffectAnimation = { duration: 1100, color: [59, 130, 246], render };

/** A soft outline widens. */
export const pulse: EffectAnimation = { duration: 900, color: [59, 130, 246], render };
