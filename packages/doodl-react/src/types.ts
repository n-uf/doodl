/**
 * Types for Page Annotation (multi-page document support)
 */

import type {
  ActivationAnimationType,
  DoodlOptions,
  DrawShape,
  DrawTool,
  ShapeStyle,
  TextStyle,
} from "@n-uf/doodl";

// =============================================================================
// MULTI-PAGE ANNOTATIONS
// =============================================================================

/**
 * Per-page annotation storage
 * Key: page number (1-indexed)
 * Value: array of shapes for that page
 */
export type PageAnnotations = Map<number, DrawShape[]>;

/**
 * Serializable version of PageAnnotations for JSON export/import
 */
export interface SerializedPageAnnotations {
  version: 1;
  pages: Array<{
    pageNumber: number;
    shapes: DrawShape[];
  }>;
}

// =============================================================================
// PAGE COORDINATE CONTEXT
// =============================================================================

/**
 * Page coordinate context for transforms
 */
export interface PageCoordinateContext {
  /** Page width in native units (e.g., PDF points at 72 DPI) */
  pageWidth: number;
  /** Page height in native units */
  pageHeight: number;
  /** Current render scale */
  scale: number;
}

/**
 * Options for creating a page annotation controller
 */
export interface PageAnnotationControllerOptions {
  /** Page width in native units */
  pageWidth: number;
  /** Page height in native units */
  pageHeight: number;
  /** Initial scale factor */
  scale?: number;
  /** Initial shapes (in page coordinates) */
  initialShapes?: DrawShape[];
  /** Initial tool */
  initialTool?: DrawTool;
  /** Initial style */
  initialStyle?: ShapeStyle;
  /**
   * Initial text style for new text (font family, size, weight, style,
   * alignment, colour, opacity). Fields left out keep the defaults. It
   * survives a re-attach (a canvas change that creates a new engine instance).
   */
  initialTextStyle?: Partial<TextStyle>;
  /** Merge overlapping text highlight rects (default: true) */
  mergeHighlights?: boolean;
  /**
   * Selection-only mode (default: false).
   * Disables draw/edit/drag/resize; pointer selection still works.
   */
  readOnly?: boolean;
  /**
   * Allow activation-frame `ping()` animation (default: true).
   * When false, `ping()` is a no-op.
   */
  enablePing?: boolean;
  /**
   * Default `ping()` animation when `type` is omitted (default: `"ping"`).
   * Built-ins: `"ping"` | `"locateFlash"` | `"pulse"`.
   */
  defaultActivationAnimation?: ActivationAnimationType;
  /**
   * Cap on the device pixel ratio the canvas buffer is sized by (default: no
   * cap): the core's `performanceConfig.rendering.maxDevicePixelRatio`. A value
   * below the display's ratio, even below 1, keeps a very large canvas inside
   * a browser's size limits: marks are softer, never wrong. An attached canvas
   * is resized to a new value at once, with the selection and the undo history
   * kept; without one it is read at the next attach.
   */
  maxDevicePixelRatio?: number;
  /**
   * Smallest stroke width, in CSS pixels, a stroke is drawn with (default: 0,
   * no floor): the core's `minStrokePx`. Display only: stored widths are not
   * changed. An attached canvas is redrawn with a new value at once, with the
   * selection and the undo history kept; without one it is read at the next
   * attach.
   */
  minStrokePx?: number;
  /**
   * The drawing tools that adjust the selection (the core's
   * `selectionAdjustingTools`; default `["rect", "ellipse", "polygon", "text"]`).
   * An attached canvas takes a new list at once (`setSelectionAdjustingTools`),
   * with the selection and the undo history kept; without one it is read at
   * the next attach.
   */
  selectionAdjustingTools?: DoodlOptions["selectionAdjustingTools"];
  /**
   * The host's own cursors for the tools (the core's `cursors` option): CSS
   * `cursor` values by tool, or `false` for the browser's own.
   */
  cursors?: DoodlOptions["cursors"];
}

/**
 * Events emitted by PageAnnotationController
 */
export interface PageAnnotationEvents {
  /** Fired when shapes change (shapes in page coordinates) */
  shapesChange: (shapes: DrawShape[]) => void;
  /** Fired when tool changes */
  toolChange: (tool: DrawTool) => void;
  /** Fired when style changes */
  styleChange: (style: ShapeStyle) => void;
  /** Fired when the text style for new text changes (`setTextStyle`) */
  textStyleChange: (style: TextStyle) => void;
  /** Fired when history state changes */
  historyChange: (state: { canUndo: boolean; canRedo: boolean }) => void;
  /** Fired when selection changes (selected shape IDs) */
  selectionChange: (selectedIds: string[]) => void;
}

export type PageAnnotationEventName = keyof PageAnnotationEvents;
