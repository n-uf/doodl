/**
 * Text extraction for freehand shapes
 *
 * Freehand paths use DOM intersection to find text under the stroke and, when the
 * path is closed, inside the loop it encloses, snapped to whole words (a word is
 * taken when at least half of it is covered).
 */

import type {
  ExtractedText,
  TextExtractionContext,
  TextExtractor,
} from "../common/types/text-extract";
import { extractTextFromBounds } from "../common/utils/text-intersection";
import { getTextAreaBounds } from "../common/utils/text-region";
import type { FreehandShape } from "./types";

/**
 * Extract text from a freehand shape
 *
 * Coverage is the swept stroke (the path widened by its stroke width, a hairline
 * at least) plus, for a closed path, the area it encloses: a highlighter stroke
 * across a line takes the words it crosses, a lasso takes the words it encloses.
 */
export const extractText: TextExtractor<FreehandShape> = (
  shape,
  context: TextExtractionContext
): ExtractedText => {
  if (!context.textLayer) {
    return { content: "", source: "none" };
  }

  // Handle empty path (a perfectly straight stroke has zero-height bounds but is not empty)
  if (shape.points.length === 0) {
    return { content: "", source: "none" };
  }

  // The stroke width is in page units, or in screen px when the style says so.
  const strokeWidth = shape.style.strokeWidth ?? 2;
  const geometry = {
    kind: "freehand",
    points: shape.points,
    closed: shape.closed,
    strokeWidth: shape.style.screenSpaceStroke
      ? strokeWidth / context.scale
      : strokeWidth,
  } as const;
  const text = extractTextFromBounds(
    context.textLayer,
    getTextAreaBounds(geometry),
    context.scale,
    context.offset,
    { snap: "word", geometry }
  );

  if (!text) {
    return { content: "", source: "none" };
  }

  return {
    content: text,
    source: "dom-intersection",
    partial: true,
  };
};

