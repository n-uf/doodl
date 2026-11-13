/**
 * Text extraction for rectangle shapes
 *
 * Rectangles use DOM intersection to find text within their bounds (their
 * rotated outline when they carry a rotation), snapped to whole words (a word is
 * taken when at least half of it is inside).
 * Falls back to stored text property when DOM extraction fails.
 */

import type {
  ExtractedText,
  TextExtractionContext,
  TextExtractor,
} from "../common/types/text-extract";
import { extractTextFromBounds } from "../common/utils/text-intersection";
import { getTextAreaBounds } from "../common/utils/text-region";
import { getRectBounds, type RectShape } from "./types";

/**
 * Extract text from a rectangle shape
 *
 * Finds text in the DOM text layer that intersects with the rectangle bounds.
 * Falls back to stored text property only when text layer is unavailable.
 *
 * When text layer IS available, always returns "dom-intersection" source,
 * even if empty (valid signal for blank zones).
 */
export const extractText: TextExtractor<RectShape> = (
  shape,
  context: TextExtractionContext
): ExtractedText => {
  // If no text layer, fall back to stored text
  if (!context.textLayer) {
    if (shape.text) {
      return { content: shape.text, source: "shape-property" };
    }
    return { content: "", source: "none" };
  }

  // Text layer available - always use DOM extraction result
  // Empty string is valid (shape over blank zone)
  // A rotated rect is matched by its own outline; an upright one by its bounds.
  const geometry = shape.rotation
    ? ({
        kind: "rect",
        x: shape.x,
        y: shape.y,
        width: shape.width,
        height: shape.height,
        rotation: shape.rotation,
      } as const)
    : undefined;
  const text = extractTextFromBounds(
    context.textLayer,
    geometry ? getTextAreaBounds(geometry) : getRectBounds(shape),
    context.scale,
    context.offset,
    geometry ? { snap: "word", geometry } : { snap: "word" }
  );

  return {
    content: text,
    source: "dom-intersection",
    partial: true,
  };
};

