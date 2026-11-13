/**
 * Text Highlight shape type definitions
 */

import type { Bounds } from "../../types/geometry";
import type { DrawShape } from "../common/registry";

/**
 * Text Highlight shape
 * Represents highlighted text regions from DOM selection
 */
export interface TextHighlightShape extends DrawShape {
  type: "text-highlight";
  /** Multiple rects for multi-line selections */
  rects: Bounds[];
  /**
   * Text covered by `rects` (for search/export).
   * Re-derived from the rects whenever they change and a text layer is
   * available; see `textStale`.
   */
  text: string;
  /**
   * True when `rects` changed (erase, split, move, merge) but no text layer
   * was available to re-derive `text`, so `text` may no longer match the rects.
   * Absent when `text` is known to match.
   */
  textStale?: boolean;
  /** Optional anchor info for re-anchoring */
  anchor?: TextHighlightAnchor;
}

/**
 * Anchor information for re-associating highlight with DOM text
 */
export interface TextHighlightAnchor {
  /** Container element selector or id */
  containerId?: string;
  /** Start character offset in text content */
  startOffset: number;
  /** End character offset in text content */
  endOffset: number;
}
