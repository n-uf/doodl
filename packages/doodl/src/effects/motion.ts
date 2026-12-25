/** The person asked for less motion, or the caller for them: then an outline stands still and only fades. */
export const isStill = (asked?: { readonly reducedMotion?: boolean }): boolean =>
  asked?.reducedMotion ?? globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
