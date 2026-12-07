/**
 * Text extraction for freehand shapes: the shared area-mark rule
 * (see `common/area-text-extract.ts`) over the path's bounding box.
 * Note: uses rectangular bounds, not precise path intersection.
 */

import { extractAreaText } from "../common/area-text-extract";
import type { TextExtractor } from "../common/types/text-extract";
import { getFreehandBounds, type FreehandShape } from "./types";

export const extractText: TextExtractor<FreehandShape> = (shape, context) =>
  extractAreaText(shape, getFreehandBounds(shape), context);
