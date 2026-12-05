/**
 * Text Highlight validation
 */

import {
  hasValidDrawShape,
  isValidRects,
} from "../common/utils/validation";
import type { TextHighlightShape } from "./types";

/**
 * Validate a text highlight shape
 */
export function isValidTextHighlight(obj: unknown): obj is TextHighlightShape {
  // Type, id and style
  if (!hasValidDrawShape(obj, "text-highlight")) return false;

  const shape = obj as Record<string, unknown>;

  // Rects check
  if (!isValidRects(shape.rects)) return false;

  // Text check
  return typeof shape.text === "string";
}
