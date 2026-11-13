/**
 * Text Highlight Merge - Merge overlapping/adjacent highlight rects
 *
 * Supports:
 * 1. Intra-shape: Merge rects within a single selection
 * 2. Inter-shape: Merge new highlight with existing highlights
 *
 * Algorithm:
 * 1. Group rects by Y-center (same text line)
 * 2. Sort each row by X
 * 3. Merge overlapping/adjacent rects in row
 */

import { DEFAULT_BEHAVIOR_PRESET } from "../../types/behavior";
import type { Bounds } from "../../types/geometry";
import {
  deriveTextFromRects,
  sortRectsInReadingOrder,
  type HighlightTextContext,
} from "./text-derive";
import type { TextHighlightShape } from "./types";

// =============================================================================
// TYPES
// =============================================================================

export interface HighlightMergeOptions {
  /** Y-tolerance for same-row grouping (default: 3) */
  rowTolerance?: number;
  /** X-gap tolerance for adjacent merge (default: 2) */
  gapTolerance?: number;
  /**
   * Text layer to derive a merged shape's text from (shape merges only).
   * Without it the texts are combined in reading order and the result is
   * marked `textStale` unless it is exact.
   */
  textContext?: HighlightTextContext;
}

// =============================================================================
// MAIN FUNCTION
// =============================================================================

/**
 * Merge overlapping/adjacent highlight rects into minimal set
 */
export function mergeHighlightRects(
  rects: Bounds[],
  options: HighlightMergeOptions = {}
): Bounds[] {
  const { rowTolerance = 3, gapTolerance = 2 } = options;

  if (rects.length <= 1) return rects;

  // Group by Y-center (same text line)
  const rows = groupByRow(rects, rowTolerance);

  // Merge each row
  const merged: Bounds[] = [];
  for (const row of rows) {
    merged.push(...mergeRow(row, gapTolerance));
  }

  return merged;
}

// =============================================================================
// HELPERS
// =============================================================================

/**
 * Group rects into rows based on Y-center proximity
 */
function groupByRow(rects: Bounds[], tolerance: number): Bounds[][] {
  const sorted = [...rects].sort((a, b) => centerY(a) - centerY(b));
  const rows: Bounds[][] = [];
  let currentRow: Bounds[] = [];
  let currentY = -Infinity;

  for (const rect of sorted) {
    const y = centerY(rect);
    if (y - currentY > tolerance && currentRow.length > 0) {
      rows.push(currentRow);
      currentRow = [];
    }
    currentRow.push(rect);
    currentY = y;
  }

  if (currentRow.length > 0) {
    rows.push(currentRow);
  }

  return rows;
}

/**
 * Merge overlapping/adjacent rects within a single row
 */
function mergeRow(rects: Bounds[], gap: number): Bounds[] {
  if (rects.length <= 1) return rects;

  // Sort by X position
  const sorted = [...rects].sort((a, b) => a.x - b.x);
  const merged: Bounds[] = [];
  let current = { ...sorted[0]! };

  for (let i = 1; i < sorted.length; i++) {
    const next = sorted[i]!;

    // Check if rects overlap or are adjacent (within gap tolerance)
    if (next.x <= current.x + current.width + gap) {
      // Merge: extend current rect to encompass both
      const right = Math.max(current.x + current.width, next.x + next.width);
      const top = Math.min(current.y, next.y);
      const bottom = Math.max(current.y + current.height, next.y + next.height);

      current = {
        x: current.x,
        y: top,
        width: right - current.x,
        height: bottom - top,
      };
    } else {
      // Gap too large, finalize current and start new
      merged.push(current);
      current = { ...next };
    }
  }

  // Don't forget the last rect
  merged.push(current);

  return merged;
}

/**
 * Get Y-center of a rect
 */
function centerY(rect: Bounds): number {
  return rect.y + rect.height / 2;
}

// =============================================================================
// INTER-SHAPE MERGING
// =============================================================================

/**
 * Check if two bounds overlap or are adjacent
 */
function boundsOverlap(a: Bounds, b: Bounds, tolerance: number = 2): boolean {
  return !(
    a.x + a.width + tolerance < b.x ||
    b.x + b.width + tolerance < a.x ||
    a.y + a.height + tolerance < b.y ||
    b.y + b.height + tolerance < a.y
  );
}

/**
 * Check if two text highlight shapes have any overlapping rects
 */
export function highlightShapesOverlap(
  a: TextHighlightShape,
  b: TextHighlightShape,
  options: HighlightMergeOptions = {}
): boolean {
  const { gapTolerance = 2, rowTolerance = 3 } = options;

  for (const rectA of a.rects) {
    for (const rectB of b.rects) {
      // Check if rects are on same row (Y overlap)
      const aCenter = centerY(rectA);
      const bCenter = centerY(rectB);
      if (
        Math.abs(aCenter - bCenter) <=
        rowTolerance + Math.max(rectA.height, rectB.height) / 2
      ) {
        // Check X overlap
        if (boundsOverlap(rectA, rectB, gapTolerance)) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Intelligently combine text from two highlights
 * Avoids duplication when texts overlap or one contains the other
 */
function combineHighlightText(textA: string, textB: string): string {
  // Exact match
  if (textA === textB) return textA;

  // One contains the other
  if (textA.includes(textB)) return textA;
  if (textB.includes(textA)) return textB;

  // Check for significant overlap (one ends where other begins)
  const minOverlap = Math.min(textA.length, textB.length, 10);
  for (let i = minOverlap; i >= 3; i--) {
    // Check if end of A matches start of B
    if (textA.slice(-i) === textB.slice(0, i)) {
      return textA + textB.slice(i);
    }
    // Check if end of B matches start of A
    if (textB.slice(-i) === textA.slice(0, i)) {
      return textB + textA.slice(i);
    }
  }

  // No overlap found - concatenate with space. Never drop one text: the rects
  // are unioned, so both texts describe covered text.
  return `${textA} ${textB}`.trim();
}

/** Stable deep equality (object key order does not matter) */
function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object") return false;
  if (a === null || b === null) return false;

  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    if (a.length !== b.length) return false;
    return a.every((item, i) => deepEqual(item, b[i]));
  }

  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  // Keys holding `undefined` count as absent
  const keysA = Object.keys(objA).filter((k) => objA[k] !== undefined);
  const keysB = Object.keys(objB).filter((k) => objB[k] !== undefined);
  if (keysA.length !== keysB.length) return false;
  return keysA.every(
    (key) =>
      Object.prototype.hasOwnProperty.call(objB, key) &&
      deepEqual(objA[key], objB[key])
  );
}

/**
 * Whether two highlights may be merged into one shape.
 *
 * Highlights that differ in `metadata` (consumer data such as link ids),
 * `behavior` or `anchor` stay separate: a merge would keep only the first
 * shape's values and silently lose the other's.
 */
export function canMergeHighlightShapes(
  a: TextHighlightShape,
  b: TextHighlightShape
): boolean {
  const extraA = a as TextHighlightShape & { metadata?: unknown };
  const extraB = b as TextHighlightShape & { metadata?: unknown };
  return (
    deepEqual(extraA.metadata, extraB.metadata) &&
    deepEqual(
      a.behavior ?? DEFAULT_BEHAVIOR_PRESET,
      b.behavior ?? DEFAULT_BEHAVIOR_PRESET
    ) &&
    deepEqual(a.anchor, b.anchor)
  );
}

/** Whether every rect of `inner` lies inside some rect of `outer` */
function rectsCovered(inner: Bounds[], outer: Bounds[]): boolean {
  const eps = 0.5;
  return inner.every((r) =>
    outer.some(
      (o) =>
        r.x >= o.x - eps &&
        r.y >= o.y - eps &&
        r.x + r.width <= o.x + o.width + eps &&
        r.y + r.height <= o.y + o.height + eps
    )
  );
}

/** Whether `a` starts before `b` in reading order */
function startsBefore(a: TextHighlightShape, b: TextHighlightShape): boolean {
  const ra = sortRectsInReadingOrder(a.rects)[0];
  const rb = sortRectsInReadingOrder(b.rects)[0];
  if (!ra || !rb) return true;
  const dy = centerY(ra) - centerY(rb);
  if (Math.abs(dy) > Math.max(3, Math.min(ra.height, rb.height) / 2)) {
    return dy < 0;
  }
  return ra.x <= rb.x;
}

/**
 * Text and staleness of a merge when no text layer can derive it.
 *
 * Exact only when one highlight's rects lie inside the other's (equal texts
 * alone do not count: "ha" + "ha" side by side cover "haha"); otherwise the
 * texts are combined in reading order and flagged stale (the combination is a
 * best effort, not what the rects cover).
 */
function combineWithoutTextLayer(
  a: TextHighlightShape,
  b: TextHighlightShape
): { text: string; stale: boolean } {
  if (rectsCovered(b.rects, a.rects)) {
    return { text: a.text, stale: a.textStale === true };
  }
  if (rectsCovered(a.rects, b.rects)) {
    return { text: b.text, stale: b.textStale === true };
  }

  const [first, second] = startsBefore(a, b) ? [a, b] : [b, a];
  // Best effort, always flagged stale. Equal texts over different rects give
  // one copy ("ha" + "ha" -> "ha") rather than an invented "ha ha"; with a
  // text layer the text derives from the rects instead ("haha").
  return { text: combineHighlightText(first.text, second.text), stale: true };
}

/**
 * Merge two text highlight shapes into one
 *
 * Combines all rects and merges overlapping ones. The result keeps every
 * field of the first shape (`id`, `style`, `behavior`, `anchor`, consumer
 * metadata); only `rects` and `text` change. Callers that must not lose the
 * second shape's data check `canMergeHighlightShapes` first (as
 * `mergeWithExistingHighlights` does).
 *
 * `text` is derived from the merged rects when `options.textContext` can
 * supply a text layer. Otherwise the two texts are combined in reading order
 * and `textStale` is set unless the result is exact.
 */
export function mergeHighlightShapes(
  a: TextHighlightShape,
  b: TextHighlightShape,
  options: HighlightMergeOptions = {}
): TextHighlightShape {
  // Combine all rects and merge them
  const allRects = [...a.rects, ...b.rects];
  const mergedRects = mergeHighlightRects(allRects, options);

  const { textStale: _textStale, ...base } = a;

  const derived = deriveTextFromRects(mergedRects, options.textContext);
  if (derived !== null) {
    return { ...base, rects: mergedRects, text: derived };
  }

  const combined = combineWithoutTextLayer(a, b);
  return {
    ...base,
    rects: mergedRects,
    text: combined.text,
    ...(combined.stale ? { textStale: true } : {}),
  };
}

/**
 * Result of trying to merge a new highlight with existing shapes
 */
export interface MergeWithExistingResult {
  /** The merged shape (or original if no merge) */
  shape: TextHighlightShape;
  /** IDs of shapes that were merged (to be removed) */
  mergedIds: string[];
}

/**
 * Try to merge a new highlight shape with existing highlight shapes
 * Returns the merged shape and IDs of shapes that were consumed.
 * Overlapping highlights whose `metadata`, `behavior` or `anchor` differ are
 * left alone (see `canMergeHighlightShapes`).
 */
export function mergeWithExistingHighlights(
  newShape: TextHighlightShape,
  existingShapes: TextHighlightShape[],
  options: HighlightMergeOptions = {}
): MergeWithExistingResult {
  let result = newShape;
  const mergedIds: string[] = [];

  for (const existing of existingShapes) {
    if (
      highlightShapesOverlap(result, existing, options) &&
      canMergeHighlightShapes(result, existing)
    ) {
      result = mergeHighlightShapes(result, existing, options);
      mergedIds.push(existing.id);
    }
  }

  return { shape: result, mergedIds };
}
