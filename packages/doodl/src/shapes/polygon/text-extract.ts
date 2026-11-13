/**
 * Text extraction for polygon shapes
 *
 * Polygons use DOM intersection to find text under their own outline, snapped to
 * whole words (a word is taken when at least half of it is inside the polygon).
 */

import type {
  ExtractedText,
  TextExtractionContext,
  TextExtractor,
} from "../common/types/text-extract";
import { extractTextFromBounds } from "../common/utils/text-intersection";
import { getTextAreaBounds } from "../common/utils/text-region";
import type { PolygonShape } from "./types";

/**
 * Extract text from a polygon shape
 *
 * Finds text in the DOM text layer under the polygon itself, not its bounding
 * box: a diagonal polygon leaves out the words in the corners it does not cover.
 */
export const extractText: TextExtractor<PolygonShape> = (
  shape,
  context: TextExtractionContext
): ExtractedText => {
  if (!context.textLayer) {
    return { content: "", source: "none" };
  }

  // Handle empty polygon (a polygon needs an inside)
  if (shape.points.length < 3) {
    return { content: "", source: "none" };
  }

  const geometry = { kind: "polygon", points: shape.points } as const;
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

