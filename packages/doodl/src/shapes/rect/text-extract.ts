/**
 * Text extraction for rectangle shapes: the shared area-mark rule
 * (see `common/area-text-extract.ts`) over the rectangle's bounds.
 */

import { extractAreaText } from "../common/area-text-extract";
import type { TextExtractor } from "../common/types/text-extract";
import { getRectBounds, type RectShape } from "./types";

export const extractText: TextExtractor<RectShape> = (shape, context) =>
  extractAreaText(shape, getRectBounds(shape), context);
