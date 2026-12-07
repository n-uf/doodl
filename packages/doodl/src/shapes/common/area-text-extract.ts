/**
 * The text under an area mark (rect, ellipse, polygon, freehand): one rule.
 *
 * The mark's bounding box is read against the text layer and snapped to whole
 * words (a word is taken when at least half of it is inside).
 *
 * - No text layer: the stored `shape.text` is the fallback ("shape-property"),
 *   or nothing ("none") when the mark has none.
 * - A text layer: always a "dom-intersection" result, even an empty one. An empty
 *   string is a valid signal (a blank zone), so a mark moved off its words stops
 *   claiming them. A mark with no area (zero width or height) covers no words.
 */

import type { Bounds } from "../../types/geometry";
import type { ExtractedText, TextExtractionContext } from "./types/text-extract";
import type { DrawShape } from "./types/shape";
import { extractTextFromBounds } from "./utils/text-intersection";

export function extractAreaText(
  shape: DrawShape,
  bounds: Bounds,
  context: TextExtractionContext
): ExtractedText {
  if (!context.textLayer) {
    return shape.text
      ? { content: shape.text, source: "shape-property" }
      : { content: "", source: "none" };
  }

  return {
    content:
      bounds.width > 0 && bounds.height > 0
        ? extractTextFromBounds(
            context.textLayer,
            bounds,
            context.scale,
            context.offset,
            { snap: "word" }
          )
        : "",
    source: "dom-intersection",
    partial: true,
  };
}
