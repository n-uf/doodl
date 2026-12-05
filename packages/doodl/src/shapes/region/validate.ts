/**
 * Region shape validation
 */

import {
  hasValidDrawShape,
  isValidRects,
} from "../common/utils/validation";
import type { RegionShape } from "./types";

/**
 * Validate a region shape
 */
export function isValidRegion(obj: unknown): obj is RegionShape {
  // Type, id and style
  if (!hasValidDrawShape(obj, "region")) return false;

  const shape = obj as Record<string, unknown>;

  // Rects check
  if (!isValidRects(shape.rects)) return false;

  // Metadata is optional, but if present should be an object
  if (shape.metadata !== undefined && typeof shape.metadata !== "object") {
    return false;
  }

  return true;
}
