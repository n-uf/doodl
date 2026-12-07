/**
 * Text extraction for ellipse shapes: the shared area-mark rule
 * (see `common/area-text-extract.ts`) over the ellipse's bounding box.
 * Note: uses rectangular bounds, not precise ellipse intersection.
 */

import { extractAreaText } from "../common/area-text-extract";
import type { TextExtractor } from "../common/types/text-extract";
import { getEllipseBounds, type EllipseShape } from "./types";

export const extractText: TextExtractor<EllipseShape> = (shape, context) =>
  extractAreaText(shape, getEllipseBounds(shape), context);
