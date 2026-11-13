/**
 * Text extraction for ellipse shapes
 *
 * Ellipses use DOM intersection to find text under their own outline (rotation
 * included), snapped to whole words (a word is taken when at least half of it is
 * inside the ellipse).
 */

import type {
  ExtractedText,
  TextExtractionContext,
  TextExtractor,
} from "../common/types/text-extract";
import { extractTextFromBounds } from "../common/utils/text-intersection";
import { getTextAreaBounds } from "../common/utils/text-region";
import type { EllipseShape } from "./types";

/**
 * Extract text from an ellipse shape
 *
 * Finds text in the DOM text layer under the ellipse itself, not its bounding
 * box: words in the corners of the box that the ellipse does not cover are left out.
 */
export const extractText: TextExtractor<EllipseShape> = (
  shape,
  context: TextExtractionContext
): ExtractedText => {
  if (!context.textLayer) {
    return { content: "", source: "none" };
  }

  const geometry = {
    kind: "ellipse",
    cx: shape.cx,
    cy: shape.cy,
    rx: shape.rx,
    ry: shape.ry,
    rotation: shape.rotation,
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

