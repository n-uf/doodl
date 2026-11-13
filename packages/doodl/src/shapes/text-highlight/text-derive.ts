/**
 * Text Highlight text derivation
 *
 * A highlight's `text` must always describe what its rects cover. This module
 * derives the text from the final rects (after subtract, split, transform,
 * merge or selection) with the same character-precise extraction the other
 * shapes use (`extractTextFromBounds`), one rect at a time, in reading order.
 *
 * Without a text layer the text cannot be re-derived. Callers then keep the
 * stored text and flag it with `textStale` instead of inventing a value.
 */

import type { Bounds } from "../../types/geometry";
import type { TextExtractionContext } from "../common/types/text-extract";
import { extractTextFromBounds } from "../common/utils/text-intersection";
import type { TextHighlightShape } from "./types";

// =============================================================================
// TYPES
// =============================================================================

/**
 * Where to read text from when a highlight's rects change.
 *
 * `textLayer` is the usual source. `extractRectText` replaces the DOM
 * extraction (used by tests with fake character boxes, or by consumers that
 * own a different text source); it receives one rect in logical coordinates.
 */
export interface HighlightTextContext extends TextExtractionContext {
  extractRectText?: (rect: Bounds) => string;
}

// =============================================================================
// READING ORDER
// =============================================================================

const ROW_TOLERANCE = 3;

function centerY(rect: Bounds): number {
  return rect.y + rect.height / 2;
}

/**
 * Order rects top-to-bottom by row, left-to-right within a row.
 * Rects whose centers are within the row tolerance of the row's first rect
 * (at least half a rect height) share a row.
 */
export function sortRectsInReadingOrder(rects: Bounds[]): Bounds[] {
  const byY = [...rects].sort((a, b) => centerY(a) - centerY(b));
  const rows: Bounds[][] = [];
  let rowStart: Bounds | null = null;

  for (const rect of byY) {
    const tolerance = Math.max(
      ROW_TOLERANCE,
      rowStart ? Math.max(rowStart.height, rect.height) / 2 : 0
    );
    if (rowStart && centerY(rect) - centerY(rowStart) <= tolerance) {
      rows[rows.length - 1]!.push(rect);
    } else {
      rows.push([rect]);
      rowStart = rect;
    }
  }

  return rows.flatMap((row) => row.sort((a, b) => a.x - b.x));
}

function contains(outer: Bounds, inner: Bounds): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

/** Drop rects fully covered by another rect (their text would repeat) */
function dropCoveredRects(rects: Bounds[]): Bounds[] {
  return rects.filter(
    (rect, i) =>
      !rects.some(
        (other, j) =>
          j !== i &&
          contains(other, rect) &&
          // identical rects: keep the first only
          (!contains(rect, other) || j < i)
      )
  );
}

// =============================================================================
// DERIVATION
// =============================================================================

/** Whether the context can produce text at all */
export function canDeriveText(
  context: HighlightTextContext | null | undefined
): context is HighlightTextContext {
  return !!context && (!!context.extractRectText || !!context.textLayer);
}

function extractRect(context: HighlightTextContext, rect: Bounds): string {
  if (context.extractRectText) return context.extractRectText(rect);
  return extractTextFromBounds(
    context.textLayer as HTMLElement,
    rect,
    context.scale,
    context.offset
  );
}

/**
 * Derive the text covered by `rects`, or `null` when it cannot be derived
 * (no text layer, extraction threw, or nothing was found under the rects).
 *
 * Rects are visited in reading order. Pieces on the same row that touch are
 * concatenated as extracted (a space only if the extractor returned one at the
 * boundary); every other piece boundary is a single space. Note that
 * `extractTextFromBounds` trims its result, so with the DOM extractor a space
 * at a rect edge is already gone (triage item 4, owned elsewhere).
 */
export function deriveTextFromRects(
  rects: Bounds[],
  context: HighlightTextContext | null | undefined
): string | null {
  if (!canDeriveText(context) || rects.length === 0) return null;

  let result = "";
  let previous: Bounds | null = null;

  try {
    for (const rect of sortRectsInReadingOrder(dropCoveredRects(rects))) {
      // Keep the extractor's whitespace: the separator between touching rects
      // is decided from the untrimmed text ("John " + "Smith" -> "John Smith",
      // "Hel" + "lo" -> "Hello"). Whitespace is collapsed at the end.
      const piece = extractRect(context, rect);
      if (!piece) continue;

      if (result) {
        const sameRow =
          previous !== null &&
          Math.abs(centerY(rect) - centerY(previous)) <=
            Math.max(ROW_TOLERANCE, Math.max(previous.height, rect.height) / 2);
        const touching =
          sameRow &&
          previous !== null &&
          rect.x - (previous.x + previous.width) <= 1;
        result += touching ? piece : ` ${piece}`;
      } else {
        result = piece;
      }
      previous = rect;
    }
  } catch {
    return null;
  }

  const text = result.replace(/\s+/g, " ").trim();
  return text.length > 0 ? text : null;
}

/**
 * Return `shape` with `text` re-derived from its rects.
 *
 * - Derived: `text` is replaced and `textStale` is cleared.
 * - Not derivable (no text layer, or nothing under the rects): `text` is kept
 *   and `textStale` is set to `true`.
 */
export function refreshHighlightText(
  shape: TextHighlightShape,
  context: HighlightTextContext | null | undefined
): TextHighlightShape {
  const derived = deriveTextFromRects(shape.rects, context);
  if (derived !== null) {
    const { textStale: _textStale, ...rest } = shape;
    return { ...rest, text: derived };
  }
  return markTextStale(shape);
}

/** Return `shape` flagged as having text that may no longer match its rects */
export function markTextStale(shape: TextHighlightShape): TextHighlightShape {
  return shape.textStale === true ? shape : { ...shape, textStale: true };
}
