import type { Bounds, SubtractRectsOptions } from "../contracts";

/** Joins the boxes that share a line and touch, so a line of text has one. */
export const mergeHighlightRects: (rects: readonly Bounds[]) => readonly Bounds[] = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};

/** What is left of `rects` without `erased`. */
export const subtractHighlightRects: (
  rects: readonly Bounds[],
  erased: readonly Bounds[],
  options?: SubtractRectsOptions
) => readonly Bounds[] = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
