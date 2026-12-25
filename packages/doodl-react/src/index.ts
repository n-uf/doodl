/**
 * @n-uf/doodl-react
 *
 * React bindings for the doodl canvas drawing library: one `DoodlDocument`, and components and hooks that show it.
 */

// =============================================================================
// COMPONENTS
// =============================================================================

export { DoodlCanvas } from "./doodl-canvas";
export type { DoodlCanvasProps, DoodlCanvasRef } from "./doodl-canvas";

export { PageAnnotationLayer } from "./page-annotation-layer";
export type { PageAnnotationLayerProps } from "./page-annotation-layer";

export { TextEditor } from "./components";
export type { TextEditorProps } from "./components";

// =============================================================================
// THE DOCUMENT
// =============================================================================

export { DoodlDocumentProvider, useDocument, useDoodlDocument, usePageShapes, useProvidedDocument } from "./document-context";
export type { DoodlDocumentProviderProps } from "./document-context";

export { annotationSchema, createAnnotationDocument, createAnnotationTools, setPageShapes } from "./annotation-document";
export type { AnnotationDocumentOptions, AnnotationShape, AnnotationToolId, AnnotationToolsOptions } from "./annotation-document";

export { useDocumentEvents, useDocumentSettings } from "./use-document-props";
export type { DocumentEventHandlers, DocumentSettings } from "./use-document-props";

export { useDocumentKeyboard } from "./use-document-keyboard";
export type { DocumentKeyboardOptions, OutsideMatcher } from "./use-document-keyboard";

export { usePageView } from "./use-page-view";
export type { UsePageViewOptions } from "./use-page-view";

// =============================================================================
// IMAGE ANNOTATION (marks in image pixels)
// =============================================================================

export { ImageAnnotation } from "./image-annotation";
export type { ImageAnnotationLayout, ImageAnnotationProps, ImageCoordinateSpace } from "./image-annotation";

// Saving, loading and exporting image marks (pure helpers, no view)
export { readImageDocument, rescaleShapes, toImageDocument } from "./image-document";
export type { ImageDocument, ImageDocumentLayout, ImageSpace } from "./image-document";
export { toBoxes } from "./image-boxes";
export type {
  BoxesLayout,
  BoxFormat,
  BoxMap,
  CocoBox,
  ImageSize,
  PercentBox,
  SkippedShape,
  ToBoxesOptions,
  VocBox,
  W3cBox,
  YoloBox,
} from "./image-boxes";

// =============================================================================
// ANNOTATION TOOLS (UI-free tool definitions)
// =============================================================================

export {
  ANNOTATION_TOOL_DEFINITIONS,
  formatShortcut,
  getToolDefinition,
  getToolsByCategory,
  getToolTooltip,
  useAnnotationShortcuts,
} from "./annotation-tools";
export type { AnnotationToolDefinition, UseAnnotationShortcutsOptions } from "./annotation-tools";

// =============================================================================
// ANNOTATION DISPLAY (what a reader calls a mark: label, icon and order by type)
// =============================================================================

export {
  ANNOTATION_TYPE_ICONS,
  ANNOTATION_TYPE_LABELS,
  ANNOTATION_TYPE_ORDER,
  compareAnnotationTypes,
  getAnnotationDisplayInfo,
  getAnnotationType,
} from "./annotation-display";
export type { AnnotationDisplayInfo } from "./annotation-display";

// =============================================================================
// TOOL ITEMS (adapter to generic toolbars; also at "@n-uf/doodl-react/tool-items")
// =============================================================================

export { DRAW_TOOL_ICONS, isDrawTool, toToolItems } from "./tool-items";
export type { ToolIconRenderer, ToolIconState, ToolItemLike, ToToolItemsOptions } from "./tool-items";

// =============================================================================
// CANVAS POOL (performance optimization)
// =============================================================================

export { annotationCanvasPool, CanvasPool, createCanvasPool } from "./canvas-pool";
export type { CanvasPoolOptions } from "./canvas-pool";
