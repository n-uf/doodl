/**
 * Text Highlight transformation
 */

import type { Point } from "../../types/geometry";
import { getTextHighlightBounds } from "./factory";
import { refreshHighlightText, type HighlightTextContext } from "./text-derive";
import type { TextHighlightShape } from "./types";

/**
 * Get the position of a text highlight (top-left of combined bounds)
 */
export function getTextHighlightPosition(shape: TextHighlightShape): Point {
  const bounds = getTextHighlightBounds(shape);
  return { x: bounds.x, y: bounds.y };
}

/**
 * Transform a text highlight by a delta
 * Transforms all rects by the same delta
 *
 * The moved rects cover different text, so `text` is re-derived from them when
 * `textContext` can supply a text layer. The shape module is called without
 * one (`transform(shape, delta)`), so the moved shape is marked `textStale`.
 * A caller with a text layer re-derives it after the user's move with
 * `refreshHighlightText` or by passing `textContext` here.
 */
export function transformTextHighlight(
  shape: TextHighlightShape,
  delta: Point,
  textContext?: HighlightTextContext
): TextHighlightShape {
  const moved: TextHighlightShape = {
    ...shape,
    rects: shape.rects.map((rect) => ({
      x: rect.x + delta.x,
      y: rect.y + delta.y,
      width: rect.width,
      height: rect.height,
    })),
    // Clear anchor since position has changed
    anchor: undefined,
  };

  if (delta.x === 0 && delta.y === 0) return moved;
  return refreshHighlightText(moved, textContext);
}
