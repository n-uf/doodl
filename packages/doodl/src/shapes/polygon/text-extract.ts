/**
 * Text extraction for polygon shapes: the shared area-mark rule
 * (see `common/area-text-extract.ts`) over the polygon's bounding box.
 * Note: uses rectangular bounds, not precise polygon intersection.
 */

import { extractAreaText } from "../common/area-text-extract";
import type { TextExtractor } from "../common/types/text-extract";
import { getPolygonBounds, type PolygonShape } from "./types";

export const extractText: TextExtractor<PolygonShape> = (shape, context) =>
  extractAreaText(shape, getPolygonBounds(shape), context);
