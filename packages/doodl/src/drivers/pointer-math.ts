/**
 * Pointer maths shared by the input drivers: the modifier keys of an event and
 * the conversion of a client point to a canvas point.
 *
 * Internal: not exported from the package.
 */

import type { DrawModifiers, Point } from "../types";
import type { View } from "../view";

/**
 * The modifier keys of a mouse, pointer or keyboard event. Ctrl and Meta are
 * one modifier (`ctrl`): Cmd is Ctrl on a Mac.
 */
export function modifiersOf(e: {
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}): DrawModifiers {
  return {
    shift: e.shiftKey,
    ctrl: e.ctrlKey || e.metaKey,
    alt: e.altKey,
  };
}

/**
 * A client point as a canvas point, in shape units: the offset from the
 * canvas's box divided by the view's scale. The box is in CSS pixels, so the
 * device pixel ratio does not enter (it only sizes the canvas buffer).
 *
 * With `size` (the logical canvas size, CSS pixels) the point is clamped to
 * the canvas, 0 to `size / scale` on each axis.
 */
export function clientToCanvas(
  canvas: HTMLCanvasElement,
  view: View,
  clientX: number,
  clientY: number,
  size?: { width: number; height: number }
): Point {
  const rect = canvas.getBoundingClientRect();
  const { scale } = view;
  let x = (clientX - rect.left) / scale;
  let y = (clientY - rect.top) / scale;
  if (size) {
    x = Math.max(0, Math.min(size.width / scale, x));
    y = Math.max(0, Math.min(size.height / scale, y));
  }
  return { x, y };
}
