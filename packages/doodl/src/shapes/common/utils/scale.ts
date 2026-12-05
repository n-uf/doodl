/**
 * Screen-constant sizes: lengths given in CSS pixels, as shape units.
 */

/**
 * A scale that is safe to divide by: a missing, zero, negative or non-finite
 * scale reads as 1.
 */
export function safeScale(scale: number | undefined): number {
  return scale !== undefined && Number.isFinite(scale) && scale > 0
    ? scale
    : 1;
}

/** A length in CSS pixels, as shape units at `scale` */
export function pxToUnits(px: number, scale: number | undefined): number {
  return px / safeScale(scale);
}
