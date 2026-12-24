/**
 * Types for PDF annotation functionality
 */

import type { DoodlDocument, PageSnapshot } from "@n-uf/doodl";
import type { AnnotationShape, PageAnnotationLayerProps } from "@n-uf/doodl-react";

export type { PdfAnnotationPageProps } from "./components/pdf-annotation-page";
export type { PdfAnnotationViewerProps } from "./components/pdf-annotation-viewer";

// =============================================================================
// PDF SOURCE
// =============================================================================

/**
 * PDF source - can be a URL string, File object, or null
 */
export type PdfSource = string | File | null;

// =============================================================================
// ANNOTATIONS
// =============================================================================

/** Shapes by page number (from 1). Pages without shapes are left out. */
export type PdfPageShapes = ReadonlyMap<number, PageSnapshot<AnnotationShape>>;

// =============================================================================
// VIEW MODES
// =============================================================================

/**
 * View mode for PDF display
 * - single: Show one page at a time with navigation
 * - scroll: Scrollable view of all pages (virtualized)
 */
export type PdfViewMode = "single" | "scroll";

// =============================================================================
// PAGE DIMENSIONS
// =============================================================================

/**
 * PDF page dimensions in points (72 DPI)
 */
export interface PageDimensions {
  width: number;
  height: number;
}

/**
 * Result from react-pdf page render
 */
export interface PageRenderResult {
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
}

// =============================================================================
// COMPONENT PROPS
// =============================================================================

/**
 * What a PDF page and a PDF viewer hand on to `PageAnnotationLayer` of `@n-uf/doodl-react`: the document,
 * its settings and events, and how the pages take the pointer and paint. See there.
 */
export interface PdfAnnotationBaseProps
  extends Omit<
    PageAnnotationLayerProps<AnnotationShape>,
    | "pageId"
    | "pageWidth"
    | "pageHeight"
    | "scale"
    | "textLayerRef"
    | "textLayerElement"
    | "shapes"
    | "onShapesChange"
    | "enabled"
    | "className"
    | "style_"
  > {
  /** Whether annotations are enabled (default: true) */
  annotationsEnabled?: boolean;
}

// =============================================================================
// HOOK RETURN TYPES
// =============================================================================

/**
 * Return type for usePdfAnnotations hook
 */
export interface UsePdfAnnotationsReturn {
  /** The document of the annotations, for `<PdfAnnotationViewer doc={doc}>` or a `<PdfAnnotationPage>` for each page */
  doc: DoodlDocument<AnnotationShape>;
  /** The shapes by page */
  annotations: PdfPageShapes;
  /** Makes a page hold these shapes. Undo does not take it back. */
  setPageAnnotations: (page: number, shapes: PageSnapshot<AnnotationShape>) => void;
  /** Get annotations for a specific page */
  getPageAnnotations: (page: number) => PageSnapshot<AnnotationShape>;
  /** Clears every page, as one step of undo */
  clearAllAnnotations: () => void;
  /** Get all shapes as flat array */
  getAllShapesFlat: () => AnnotationShape[];
  /** The annotations as JSON, of the format of `@n-uf/doodl/state` */
  exportAnnotations: () => string;
  /**
   * Replaces the annotations by saved ones, also by those of 26.x. The undo begins anew. `false`, and nothing
   * is changed, for JSON that holds none, or that has shapes on a page that is no PDF page (`pdfPageNumber`): a
   * drawing of a `<DoodlCanvas>`, say.
   */
  importAnnotations: (json: string) => boolean;
}

/**
 * Return type for usePdfTextLayer hook
 */
export interface UsePdfTextLayerReturn {
  /** Ref to attach to container element */
  containerRef: React.RefObject<HTMLDivElement | null>;
  /** The captured text layer element (or null if not found) */
  textLayerElement: HTMLElement | null;
  /** Trigger a refresh of the text layer capture */
  refresh: () => void;
}
