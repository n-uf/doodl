/**
 * Types for Page Annotation (multi-page document support)
 */

import type {
  ActivationAnimationType,
  AnnotationDocument,
  DrawShape,
  DrawTool,
  PageIdInput,
  SelectionDriverOptions,
  ShapeClickEvent,
  ShapesChangeMeta,
  ShapeStyle,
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
  /**
   * Join this shared document as page `pageId` (needs both). Marks, selection,
   * tool, style and history then live in the document. Without them the
   * controller builds its own standalone one-page engine.
   */
  document?: AnnotationDocument;
  /** The page's id in the shared document (numbers are normalised with `String`) */
  pageId?: PageIdInput;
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
   * Merge a new text highlight with the highlights it touches, and a selection's own rects (default: true). The
   * selection's own rects follow `selectionOptions.mergeHighlights` where it is given.
   */
  mergeHighlights?: boolean;
  /**
   * The text selection's options, as the engine takes them (`DoodlOptions.selectionOptions`). Its `mergeHighlights`
   * joins only the rects of the selection being made (one per row), never a new highlight with existing ones: pass
   * `mergeHighlights: false` with `selectionOptions: { mergeHighlights: true }` to keep marks apart and a fresh
   * highlight one rect per line. Absent: the engine's defaults, as before.
   */
  selectionOptions?: Omit<SelectionDriverOptions, "scale">;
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
}

/**
 * Events emitted by PageAnnotationController
 */
export interface PageAnnotationEvents {
  /**
   * Fired when shapes change (shapes in page coordinates). In a shared document
   * `meta` says who changed them and carries the id of the commit (once per
   * commit: a gesture end, a command, an undo or redo).
   */
  shapesChange: (shapes: DrawShape[], meta?: ShapesChangeMeta) => void;
  /** Fired when tool changes */
  toolChange: (tool: DrawTool) => void;
  /** Fired when style changes */
  styleChange: (style: ShapeStyle) => void;
  /**
   * Fired when history state changes. The history belongs to the document: in a
   * shared document every page's controller reports the same document-wide state.
   */
  historyChange: (state: { canUndo: boolean; canRedo: boolean }) => void;
  /** Fired when this page's share of the selection changes (selected shape IDs) */
  selectionChange: (selectedIds: string[]) => void;
  /** Fired when a clickable non-selectable mark on this page receives a plain click */
  shapeClick: (event: ShapeClickEvent) => void;
}

export type PageAnnotationEventName = keyof PageAnnotationEvents;
