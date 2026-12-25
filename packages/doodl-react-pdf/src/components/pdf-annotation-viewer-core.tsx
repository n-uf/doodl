"use client";

/**
 * PdfAnnotationViewer - Multi-page PDF viewer with annotation support
 *
 * Features:
 * - Single page or scrollable multi-page view
 * - One document for the annotations of all pages: the host's (`doc`, or that of a
 *   `<DoodlDocumentProvider>` above), or one of its own
 * - Keyboard navigation (single mode)
 * - Text markup tools on the pages' text layers
 *
 * Imports no CSS (see `./pdf-annotation-page-core`).
 */

import type { PageSnapshot } from "@n-uf/doodl";
import {
  createAnnotationDocument,
  useDocumentEvents,
  useDocumentKeyboard,
  useDocumentSettings,
  useProvidedDocument,
  type AnnotationShape,
} from "@n-uf/doodl-react";
import { isEditableKeyboardTarget } from "@n-uf/doodl/keyboard";
import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Document } from "react-pdf";
import { pdfPageId } from "../pdf-document";
import type {
  PageDimensions,
  PdfAnnotationBaseProps,
  PdfPageShapes,
  PdfSource,
  PdfViewMode,
} from "../types";
import { PdfAnnotationPage } from "./pdf-annotation-page-core";

// =============================================================================
// CONSTANTS
// =============================================================================

/** Default gap between pages in scroll mode */
const DEFAULT_PAGE_GAP = 24;

const NO_SHAPES: PageSnapshot<AnnotationShape> = [];

/**
 * react-pdf 11 suspends while a PDF loads and sends a failure to the nearest
 * Error Boundary, and then ignores `loading` / `error`. This viewer has its own
 * `loadingComponent`, `errorComponent` and `onPdfError`, so it asks for the
 * component's own loading and error behaviour (the only one react-pdf 10 has;
 * it ignores the prop). The pages below inherit it. Spread, as react-pdf 10's
 * `Document` props have no `suspense`.
 */
const DOCUMENT_OWN_LOADING = { suspense: false };

// =============================================================================
// TYPES
// =============================================================================

export interface PdfAnnotationViewerProps extends PdfAnnotationBaseProps {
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
  /**
   * Annotations by page, for a host that keeps them itself. Leave it out with a `doc`: the document has them.
   */
  annotations?: PdfPageShapes;
  /** Callback when annotations change for a page */
  onAnnotationsChange?: (page: number, shapes: PageSnapshot<AnnotationShape>) => void;
  /** Callback when PDF loads */
  onPdfLoad?: (numPages: number) => void;
  /** Callback when PDF load fails */
  onPdfError?: (error: Error) => void;
  /** Callback when page dimensions are known (of the first page in scroll mode) */
  onDimensionsChange?: (dimensions: PageDimensions | null) => void;
  /** Gap between pages in scroll mode */
  pageGap?: number;
  /** Render text layer (required for the text markup tools) */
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
}

// =============================================================================
// MAIN COMPONENT
// =============================================================================

/**
 * Multi-page PDF viewer with annotation support
 *
 * @example
 * ```tsx
 * const { doc } = usePdfAnnotations();
 *
 * <PdfAnnotationViewer source={pdfFile} scale={1.5} viewMode="scroll" doc={doc} tool="text-highlight" />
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
      doc: givenDoc,
      annotations,
      onAnnotationsChange,
      tool,
      style,
      toolColors,
      textStyle,
      renderConfig,
      keyboard,
      onSelectionChange,
      onShapeClick,
      onToolChange,
      onStyleChange,
      onTextStyleChange,
      onHistoryChange,
      onPdfLoad,
      onPdfError,
      onDimensionsChange,
      docRef,
      viewRef,
      pageGap = DEFAULT_PAGE_GAP,
      loadingComponent,
      errorComponent,
      className = "",
      style_,
      ...layer
    },
    ref
  ) => {
    // One document for all pages, with an undo for each. (Made in any case: a host may give its own later.)
    const [ownDoc] = useState(() =>
      createAnnotationDocument({
        history: { mode: "per-page" },
        pages: annotations?.size
          ? [...annotations].map(([page, shapes]) => ({ id: pdfPageId(page), shapes }))
          : [{ id: pdfPageId(1) }],
        toolColors: toolColors ?? (style ? "document" : "tool"),
      })
    );
    const provided = useProvidedDocument();
    const shared = givenDoc ?? provided;
    const doc = shared ?? ownDoc;
    useImperativeHandle(docRef, () => doc, [doc]);
    useDocumentSettings(doc, { tool, style, textStyle, renderConfig });
    useDocumentEvents(doc, { onSelectionChange, onShapeClick, onToolChange, onStyleChange, onTextStyleChange, onHistoryChange });
    const rootRef = useRef<HTMLDivElement>(null);
    const getRoot = useCallback(() => rootRef.current, []);
    useDocumentKeyboard(doc, getRoot, keyboard ?? !shared);

    const [numPages, setNumPages] = useState(0);
    const [internalPage, setInternalPage] = useState(1);
    const currentPage = controlledPage ?? internalPage;

    // Undo and the keys are for the page that is shown (a document knows a page once the PDF is loaded)
    useEffect(() => {
      if (viewMode === "single") doc.setActivePage(pdfPageId(currentPage));
    }, [doc, viewMode, currentPage, numPages]);

    // Page numbers array for scroll mode
    const pageNumbers = useMemo(
      () => Array.from({ length: numPages }, (_, i) => i + 1),
      [numPages]
    );

    // PDF load handler
    const handleDocumentLoadSuccess = useCallback(
      ({ numPages: pages }: { numPages: number }) => {
        setNumPages(pages);
        // (in order, and before any is shown)
        for (let page = 1; page <= pages; page++) {
          const pageId = pdfPageId(page);
          if (!doc.pageIds.includes(pageId)) doc.setPage(pageId);
        }
        onPdfLoad?.(pages);
      },
      [doc, onPdfLoad]
    );

    // PDF error handler
    const handleDocumentLoadError = useCallback(
      (error: Error) => {
        console.error("[PdfAnnotationViewer] PDF load error:", error);
        onPdfError?.(error);
      },
      [onPdfError]
    );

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
    useImperativeHandle(
      ref,
      () => ({
        prevPage,
        nextPage,
        goToPage,
        getCurrentPage: () => currentPage,
        getTotalPages: () => numPages,
      }),
      [prevPage, nextPage, goToPage, currentPage, numPages]
    );

    // Keyboard navigation (single mode only)
    useEffect(() => {
      if (viewMode !== "single") return;

      const handleKeyDown = (e: KeyboardEvent) => {
        // Don't intercept if user is typing, or the key has done something
        if (e.defaultPrevented || isEditableKeyboardTarget(e)) return;
        // With a shape selected the arrow keys move it
        if (e.key.startsWith("Arrow") && doc.getSelection().ids.length) return;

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
    }, [doc, viewMode, prevPage, nextPage, goToPage, numPages]);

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

    const pageProps = (page: number) => ({
      ...layer,
      doc,
      pageNumber: page,
      scale,
      keyboard: false,
      shapes: annotations && (annotations.get(page) ?? NO_SHAPES),
      onShapesChange: (shapes: PageSnapshot<AnnotationShape>) => onAnnotationsChange?.(page, shapes),
      className: "shadow-lg",
    });

    return (
      <div ref={rootRef} className={`${className}`} style={style_}>
        <Document
          file={source}
          onLoadSuccess={handleDocumentLoadSuccess}
          onLoadError={handleDocumentLoadError}
          loading={defaultLoading}
          error={defaultError}
          {...DOCUMENT_OWN_LOADING}
        >
          {viewMode === "scroll" ? (
            // Scroll mode: all pages
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: pageGap,
              }}
            >
              {pageNumbers.map((page) => (
                <PdfAnnotationPage
                  key={page}
                  {...pageProps(page)}
                  onDimensionsChange={page === 1 ? onDimensionsChange : undefined}
                />
              ))}
            </div>
          ) : (
            // Single mode: one page
            <PdfAnnotationPage
              key={`page-${currentPage}`}
              {...pageProps(currentPage)}
              onDimensionsChange={onDimensionsChange}
              viewRef={viewRef}
            />
          )}
        </Document>
      </div>
    );
  }
);

PdfAnnotationViewer.displayName = "PdfAnnotationViewer";

export default PdfAnnotationViewer;
