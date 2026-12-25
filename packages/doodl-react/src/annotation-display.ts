/**
 * Annotation Display Utilities
 *
 * Labels, icons, and display helpers for shape/annotation types, for a list of marks on a page, an image or a PDF.
 * `@n-uf/doodl-react-pdf` exports the same ones.
 */

import type { BaseShape } from "@n-uf/doodl";
import type { LineShape, TextMarkupShape } from "@n-uf/doodl/shapes";

// =============================================================================
// TYPES
// =============================================================================

/**
 * What a reader calls a shape: its type, but a text markup by its kind
 * (`"text-highlight"`, `"text-underline"`, `"text-strikeout"`, `"text-squiggly"`)
 * and a line with a head as `"arrow"`. The keys of the tables below.
 */
export function getAnnotationType(shape: BaseShape): string {
  if (shape.type === "text-markup") return `text-${(shape as TextMarkupShape).kind}`;
  if (shape.type === "line") {
    const { startHead = "none", endHead = "none" } = shape as LineShape;
    return startHead === "none" && endHead === "none" ? "line" : "arrow";
  }
  return shape.type;
}

/**
 * Human-readable labels for annotation/shape types
 */
export const ANNOTATION_TYPE_LABELS: Record<string, string> = {
  "text-highlight": "Highlight",
  "text-underline": "Underline",
  "text-strikeout": "Strikeout",
  "text-squiggly": "Squiggly",
  rect: "Rectangle",
  ellipse: "Ellipse",
  line: "Line",
  arrow: "Arrow",
  polygon: "Polygon",
  freehand: "Freehand",
  text: "Text",
};

/**
 * Unicode symbols for annotation/shape types
 */
export const ANNOTATION_TYPE_ICONS: Record<string, string> = {
  rect: "□",
  ellipse: "○",
  line: "╱",
  arrow: "↗",
  polygon: "⬡",
  freehand: "✎",
  text: "A",
  "text-highlight": "▓",
  "text-underline": "▁",
  "text-strikeout": "─",
  "text-squiggly": "∿",
};

// =============================================================================
// DISPLAY HELPERS
// =============================================================================

export interface AnnotationDisplayInfo {
  /** Human-readable label (e.g., "Rectangle") */
  label: string;
  /** Unicode symbol (e.g., "□") */
  icon: string;
}

/**
 * Get display info (label and icon) for an annotation type
 *
 * @param type - What `getAnnotationType` gives for a shape
 * @returns Object with label and icon, with sensible defaults for unknown types
 *
 * @example
 * ```ts
 * const { label, icon } = getAnnotationDisplayInfo(getAnnotationType(shape));
 * // { label: "Highlight", icon: "▓" }
 *
 * const unknown = getAnnotationDisplayInfo("custom-shape");
 * // { label: "CUSTOM-SHAPE", icon: "?" }
 * ```
 */
export function getAnnotationDisplayInfo(type: string): AnnotationDisplayInfo {
  return {
    label: ANNOTATION_TYPE_LABELS[type] ?? type.toUpperCase(),
    icon: ANNOTATION_TYPE_ICONS[type] ?? "?",
  };
}

// =============================================================================
// SORT ORDER
// =============================================================================

/**
 * Preferred display order for annotation types
 * Types not in this list will be sorted alphabetically after these.
 */
export const ANNOTATION_TYPE_ORDER: readonly string[] = [
  "text-highlight",
  "text-underline",
  "text-strikeout",
  "text-squiggly",
  "text",
  "rect",
  "ellipse",
  "line",
  "arrow",
  "polygon",
  "freehand",
] as const;

/**
 * Compare function for sorting annotation types by preferred order
 *
 * @example
 * ```ts
 * const types = ["rect", "text-highlight", "freehand"];
 * types.sort(compareAnnotationTypes);
 * // ["text-highlight", "rect", "freehand"]
 * ```
 */
export function compareAnnotationTypes(a: string, b: string): number {
  const aIndex = ANNOTATION_TYPE_ORDER.indexOf(a);
  const bIndex = ANNOTATION_TYPE_ORDER.indexOf(b);

  if (aIndex === -1 && bIndex === -1) return a.localeCompare(b);
  if (aIndex === -1) return 1;
  if (bIndex === -1) return -1;
  return aIndex - bIndex;
}
