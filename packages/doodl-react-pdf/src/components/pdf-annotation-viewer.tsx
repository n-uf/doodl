"use client";

/**
 * PdfAnnotationViewer - Multi-page PDF viewer with annotation support
 *
 * Features:
 * - Single page or scrollable multi-page view
 * - Per-page annotation storage
 * - One annotation document for all pages: one selection, one undo history, one
 *   tool and one keyboard (Delete, Ctrl/Cmd+Z, arrow nudge) across the pages
 * - Keyboard navigation (single mode)
 * - Text-highlight tool support via text layer capture
 *
 * The viewer creates the document itself, or adopts one passed as `document`
 * (to read selection and history with `useDocumentSelection` /
 * `useDocumentHistory`, or to drive it from a toolbar).
 */

import type {
  ActivationAnimationType,
  AnnotationDocument,
  DocumentHistoryState,
  DocumentSelectionChangeEvent,
  DrawShape,
  DrawTool,
  ShapeClickEvent,
  ShapeStyle,
} from "@n-uf/doodl";
import {
  AnnotationDocumentProvider,
  useAnnotationDocument,
  useAnnotationDocumentRoot,
  type PageAnnotationController,
} from "@n-uf/doodl-react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Document } from "react-pdf";
import type {
  PageAnnotations,
  PageDimensions,
  PdfSource,
  PdfViewMode,
} from "../types";
import { usePdfDocumentFile } from "../hooks/use-pdf-document-file";
import { PdfAnnotationPage } from "./pdf-annotation-page";

// =============================================================================
// CONSTANTS
// =============================================================================

/** Default gap between pages in scroll mode */
const DEFAULT_PAGE_GAP = 24;

// =============================================================================
// TYPES
// =============================================================================

export interface PdfAnnotationViewerProps {
  /** PDF source - URL string or File object */
  source: PdfSource;
  /** Current scale factor */
  scale: number;
  /** View mode: "single" or "scroll" */
  viewMode?: PdfViewMode;
  /** Current page number (1-indexed, for single mode) */
  currentPage?: number;
  /** Callback when current page changes */
  onPageChange?: (page: number) => void;
  /** Per-page annotations */
  annotations?: PageAnnotations;
  /**
   * Callback when annotations change for a page: a person's gesture, a command
   * (Delete, nudge), or an undo/redo, also on a page that is not mounted. Controlled
   * mode only (with `annotations`), as before.
   */
  onAnnotationsChange?: (page: number, shapes: DrawShape[]) => void;
  /**
   * The annotation document to adopt instead of creating one. It is the one
   * selection, undo history, tool and keyboard of all the pages. Create it with
   * `useAnnotationDocument` (`@n-uf/doodl-react`). With it, `tool`, `style` and
   * `readOnly` are applied to the document only when given.
   */
  document?: AnnotationDocument;
  /** Current annotation tool (default `"select"`; with `document`, applied only when given) */
  tool?: DrawTool;
  /** Current annotation style */
  style?: ShapeStyle;
  /** Whether annotations are enabled (default: true) */
  annotationsEnabled?: boolean;
  /** Selection-only mode (draw/edit disabled; select still works) */
  readOnly?: boolean;
  /** Allow activation-frame `ping()` animation (default: true) */
  enablePing?: boolean;
  /**
   * Default `ping()` animation when `type` is omitted (default: `"ping"`).
   */
  defaultActivationAnimation?: ActivationAnimationType;
  /** Merge overlapping text highlight rects (default: true) */
  mergeHighlights?: boolean;
  /** Callback when PDF loads */
  onPdfLoad?: (numPages: number) => void;
  /** Callback when PDF load fails */
  onPdfError?: (error: Error) => void;
  /** Callback when page dimensions are known */
  onDimensionsChange?: (dimensions: PageDimensions | null) => void;
  /**
   * Callback when the undo history changes. Document-wide: one history for all
   * pages, in both view modes (it used to report whichever page emitted last).
   */
  onHistoryChange?: (state: DocumentHistoryState) => void;
  /**
   * Callback when the selection changes. Document-wide: one selection across all
   * pages (`ids` in selection order, `byPage` grouped by page id).
   */
  onSelectionChange?: (event: DocumentSelectionChangeEvent) => void;
  /**
   * Callback when a clickable non-selectable mark on any page receives a plain
   * click in the select tool (including `readOnly: true`).
   */
  onShapeClick?: (event: ShapeClickEvent) => void;
  /**
   * Controller ref for external access (single mode: the controller of the shown
   * page). Its `undo`/`redo`/`canUndo`/`canRedo` act on the document; for the
   * history and selection of all pages use `document` or `getDocument()`.
   */
  controllerRef?: React.MutableRefObject<PageAnnotationController | null>;
  /** Gap between pages in scroll mode */
  pageGap?: number;
  /** Render text layer (required for text-highlight) */
  renderTextLayer?: boolean;
  /** Custom loading component */
  loadingComponent?: React.ReactNode;
  /** Custom error component */
  errorComponent?: React.ReactNode;
  /** Additional className */
  className?: string;
  /** Additional style */
  style_?: React.CSSProperties;
}

export interface PdfAnnotationViewerHandle {
  /** Go to previous page (single mode) */
  prevPage: () => void;
  /** Go to next page (single mode) */
  nextPage: () => void;
  /** Go to specific page */
  goToPage: (page: number) => void;
  /** Get current page */
  getCurrentPage: () => number;
  /** Get total pages */
  getTotalPages: () => number;
  /**
   * The annotation document behind all pages (the `document` prop, or the one the
   * viewer created): `undo()`, `redo()`, `getSelection()`, `select()`, `locate()`...
   */
  getDocument: () => AnnotationDocument;
}

// =============================================================================
// SCROLL MODE PAGE COMPONENT
// =============================================================================

// The page's marks, tool, style, read-only state, history and selection all live in
// the viewer's document, so a page is given none of them.
interface ScrollModePageProps {
  pageNumber: number;
  scale: number;
  annotationsEnabled: boolean;
  enablePing: boolean;
  defaultActivationAnimation: ActivationAnimationType;
  mergeHighlights: boolean;
  onDimensionsChange?: (dims: PageDimensions) => void;
  renderTextLayer: boolean;
}

const ScrollModePage: React.FC<ScrollModePageProps> = ({
  pageNumber,
  scale,
  annotationsEnabled,
  enablePing,
  defaultActivationAnimation,
  mergeHighlights,
  onDimensionsChange,
  renderTextLayer,
}) => {
  return (
    <div className="relative shadow-lg">
      <PdfAnnotationPage
        pageNumber={pageNumber}
        scale={scale}
        annotationsEnabled={annotationsEnabled}
        enablePing={enablePing}
        defaultActivationAnimation={defaultActivationAnimation}
        mergeHighlights={mergeHighlights}
        onDimensionsChange={onDimensionsChange}
        renderTextLayer={renderTextLayer}
      />
    </div>
  );
};

// =============================================================================
// MAIN COMPONENT
// =============================================================================

/**
 * Multi-page PDF viewer with annotation support
 *
 * @example
 * ```tsx
 * const { annotations, setPageAnnotations } = usePdfAnnotations();
 *
 * <PdfAnnotationViewer
 *   source={pdfFile}
 *   scale={1.5}
 *   viewMode="scroll"
 *   annotations={annotations}
 *   onAnnotationsChange={setPageAnnotations}
 *   tool="text-highlight"
 * />
 * ```
 */
export const PdfAnnotationViewer = React.forwardRef<
  PdfAnnotationViewerHandle,
  PdfAnnotationViewerProps
>(
  (
    {
      source,
      scale,
      viewMode = "single",
      currentPage: controlledPage,
      onPageChange,
      annotations,
      onAnnotationsChange,
      document: documentProp,
      tool,
      style,
      annotationsEnabled = true,
      readOnly,
      enablePing = true,
      defaultActivationAnimation = "ping",
      mergeHighlights = true,
      onPdfLoad,
      onPdfError,
      onDimensionsChange,
      onHistoryChange,
      onSelectionChange,
      onShapeClick,
      controllerRef,
      pageGap = DEFAULT_PAGE_GAP,
      renderTextLayer = true,
      loadingComponent,
      errorComponent,
      className = "",
      style_,
    },
    ref
  ) => {
    // What react-pdf loads: a File becomes an object URL, never a buffer pdf.js
    // can detach (see usePdfDocumentFile)
    const documentFile = usePdfDocumentFile(source);

    // State
    const [numPages, setNumPages] = useState(0);
    const [internalPage, setInternalPage] = useState(1);
    const [internalAnnotations, setInternalAnnotations] =
      useState<PageAnnotations>(new Map());
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- pageDimensions kept for future use
    const [pageDimensions, setPageDimensions] = useState<PageDimensions | null>(
      null
    );

    // Controlled vs uncontrolled
    const currentPage = controlledPage ?? internalPage;
    const effectiveAnnotations = annotations ?? internalAnnotations;

    // Page numbers array for scroll mode
    const pageNumbers = useMemo(
      () => Array.from({ length: numPages }, (_, i) => i + 1),
      [numPages]
    );

    // PDF load handler
    const handleDocumentLoadSuccess = useCallback(
      ({ numPages: pages }: { numPages: number }) => {
        setNumPages(pages);
        onPdfLoad?.(pages);
      },
      [onPdfLoad]
    );

    // PDF error handler
    const handleDocumentLoadError = useCallback(
      (error: Error) => {
        console.error("[PdfAnnotationViewer] PDF load error:", error);
        onPdfError?.(error);
      },
      [onPdfError]
    );

    // Shapes change handler for specific page
    const handleShapesChangeForPage = useCallback(
      (pageNum: number, newShapes: DrawShape[]) => {
        if (annotations) {
          // Controlled mode
          onAnnotationsChange?.(pageNum, newShapes);
        } else {
          // Uncontrolled mode
          setInternalAnnotations((prev) => {
            const next = new Map(prev);
            if (newShapes.length === 0) {
              next.delete(pageNum);
            } else {
              next.set(pageNum, newShapes);
            }
            return next;
          });
        }
      },
      [annotations, onAnnotationsChange]
    );

    // The one document behind all pages: the marks (synced from the annotations,
    // controlled or not, also for pages that are not mounted), the one selection,
    // history and tool. A page's change reaches the annotations through the
    // document, so undo on a page that is not mounted is heard too.
    const doc = useAnnotationDocument({
      document: documentProp,
      shapes: effectiveAnnotations,
      // An adopted document keeps its own tool and read-only state unless given
      tool: documentProp ? tool : (tool ?? "select"),
      style,
      readOnly: documentProp ? readOnly : (readOnly ?? false),
      onShapesChange: (pageId, newShapes) => {
        const pageNum = Number(pageId);
        if (Number.isInteger(pageNum)) handleShapesChangeForPage(pageNum, newShapes);
      },
      onSelectionChange,
      onHistoryChange,
      onShapeClick,
    });
    const rootRef = useAnnotationDocumentRoot(doc);

    // Page navigation
    const goToPage = useCallback(
      (page: number) => {
        const clampedPage = Math.max(1, Math.min(page, numPages));
        if (clampedPage === currentPage) return;

        if (onPageChange) {
          onPageChange(clampedPage);
        } else {
          setInternalPage(clampedPage);
        }
      },
      [numPages, currentPage, onPageChange]
    );

    const prevPage = useCallback(() => {
      goToPage(currentPage - 1);
    }, [currentPage, goToPage]);

    const nextPage = useCallback(() => {
      goToPage(currentPage + 1);
    }, [currentPage, goToPage]);

    // Expose imperative handle
    React.useImperativeHandle(
      ref,
      () => ({
        prevPage,
        nextPage,
        goToPage,
        getCurrentPage: () => currentPage,
        getTotalPages: () => numPages,
        getDocument: () => doc,
      }),
      [prevPage, nextPage, goToPage, currentPage, numPages, doc]
    );

    // The root element: the document binds focus, keys and gap clicks to it, and
    // an undo on another page scrolls that page into view (scroll mode).
    const rootElementRef = useRef<HTMLDivElement | null>(null);
    const setRootElement = useCallback(
      (element: HTMLDivElement | null) => {
        rootElementRef.current = element;
        rootRef(element);
      },
      [rootRef]
    );

    // Undo/redo that changes another page brings that page to the person: single
    // mode shows it, scroll mode scrolls it into view.
    useEffect(() => {
      return doc.on("historyApplied", ({ pageIds }) => {
        const target = Number(pageIds[0]);
        if (!Number.isInteger(target)) return;
        if (viewMode === "single") {
          // already on a page the step changed: stay
          if (!pageIds.includes(String(currentPage))) goToPage(target);
        } else {
          rootElementRef.current
            ?.querySelector(`.react-pdf__Page[data-page-number="${target}"]`)
            ?.scrollIntoView?.({ block: "nearest" });
        }
      });
    }, [doc, viewMode, currentPage, goToPage]);

    // Single mode shows one page: a selection on a page that is not shown would be
    // invisible, yet Delete and the arrows would still act on it. Leaving a page
    // drops its marks from the selection (an undo that navigates keeps the marks
    // it restored: they are on the page it navigates to).
    useEffect(() => {
      if (viewMode !== "single") return;
      const selection = doc.getSelection();
      const shown = selection.byPage.get(String(currentPage)) ?? [];
      if (shown.length === selection.ids.length) return;
      if (shown.length > 0) doc.select(shown, { mode: "replace", keepActive: true });
      else doc.clearSelection();
    }, [doc, viewMode, currentPage]);

    // Keyboard navigation (single mode only)
    useEffect(() => {
      if (viewMode !== "single") return;

      const handleKeyDown = (e: KeyboardEvent) => {
        // The document took the key: an arrow that nudges the selection is not
        // page navigation (the document handles keys first, inside its root, and
        // only when something is selected).
        if (e.defaultPrevented) return;

        // Don't intercept if user is typing
        if (
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement
        ) {
          return;
        }

        switch (e.key) {
          case "ArrowLeft":
          case "PageUp":
            e.preventDefault();
            prevPage();
            break;
          case "ArrowRight":
          case "PageDown":
            e.preventDefault();
            nextPage();
            break;
          case "Home":
            e.preventDefault();
            goToPage(1);
            break;
          case "End":
            e.preventDefault();
            goToPage(numPages);
            break;
        }
      };

      window.addEventListener("keydown", handleKeyDown);
      return () => window.removeEventListener("keydown", handleKeyDown);
    }, [viewMode, prevPage, nextPage, goToPage, numPages]);

    // No source provided
    if (!source) {
      return (
        <div
          className={`flex items-center justify-center ${className}`}
          style={style_}
        >
          <div className="text-center text-gray-500">
            <div className="text-4xl mb-4 opacity-30">◇</div>
            <div className="text-sm">No PDF loaded</div>
          </div>
        </div>
      );
    }

    // Default loading component
    const defaultLoading = loadingComponent ?? (
      <div className="flex items-center justify-center p-8 text-gray-500">
        Loading PDF...
      </div>
    );

    // Default error component
    const defaultError = errorComponent ?? (
      <div className="flex items-center justify-center p-8 text-red-500">
        Failed to load PDF
      </div>
    );

    return (
      // The root contains all pages: the document binds its keys, focus and gap
      // clicks to it. The provider hands the document to every page below.
      <AnnotationDocumentProvider document={doc}>
        <div ref={setRootElement} className={`${className}`} style={style_}>
          <Document
            file={documentFile}
            onLoadSuccess={handleDocumentLoadSuccess}
            onLoadError={handleDocumentLoadError}
            loading={defaultLoading}
            // A File's object URL is made right after the first render: until
            // then the document has no file, which reads as loading
            noData={defaultLoading}
            error={defaultError}
          >
            {viewMode === "scroll" ? (
              // Scroll mode: all pages
              <div
                className="flex flex-col items-center"
                style={{ gap: pageGap }}
              >
                {pageNumbers.map((pageNum) => (
                  <ScrollModePage
                    key={pageNum}
                    pageNumber={pageNum}
                    scale={scale}
                    annotationsEnabled={annotationsEnabled}
                    enablePing={enablePing}
                    defaultActivationAnimation={defaultActivationAnimation}
                    mergeHighlights={mergeHighlights}
                    onDimensionsChange={
                      pageNum === 1
                        ? (dims) => {
                            setPageDimensions(dims);
                            onDimensionsChange?.(dims);
                          }
                        : undefined
                    }
                    renderTextLayer={renderTextLayer}
                  />
                ))}
              </div>
            ) : (
              // Single mode: one page
              <PdfAnnotationPage
                key={`page-${currentPage}`}
                pageNumber={currentPage}
                scale={scale}
                annotationsEnabled={annotationsEnabled}
                enablePing={enablePing}
                defaultActivationAnimation={defaultActivationAnimation}
                mergeHighlights={mergeHighlights}
                onDimensionsChange={(dims) => {
                  setPageDimensions(dims);
                  onDimensionsChange?.(dims);
                }}
                controllerRef={controllerRef}
                renderTextLayer={renderTextLayer}
                className="shadow-lg"
              />
            )}
          </Document>
        </div>
      </AnnotationDocumentProvider>
    );
  }
);

PdfAnnotationViewer.displayName = "PdfAnnotationViewer";

export default PdfAnnotationViewer;
