"use client";

/**
 * PDF Content - Multi-page PDF rendering with annotation layer for DoodleGo
 *
 * Features:
 * - One document (`usePdfAnnotations`) for the annotations of all pages
 * - Page navigation (prev/next, page selector)
 * - Keyboard shortcuts for navigation
 * - Scroll mode: scroll through all pages
 *
 * Uses @n-uf/doodl-react-pdf for core annotation functionality,
 * adding themed UI styling for DoodleGo.
 */

import type { DoodlDocument, PageView } from "@n-uf/doodl";
import type { AnnotationShape } from "@n-uf/doodl-react";
import {
  pdfPageId,
  type PdfAnnotationPageProps,
  type PdfSource,
  type PdfViewMode,
} from "@n-uf/doodl-react-pdf";
import React, {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { isEditableKeyEvent } from "../hooks/use-keyboard-shortcuts";
import type { ThemeTokens } from "../tokens/themes";

// What this block is used with
export { usePdfAnnotations } from "@n-uf/doodl-react-pdf";
export type { PdfSource, PdfViewMode } from "@n-uf/doodl-react-pdf";

// Dynamically import Document and PdfAnnotationPage from doodl-pdf-react
// IMPORTANT: Both must come from the same module to share React context
const ReactPdfDocument = lazy(() =>
  import("@n-uf/doodl-react-pdf/components").then((mod) => ({
    default: mod.PdfDocument,
  })),
);

const PdfAnnotationPage = lazy(() =>
  import("@n-uf/doodl-react-pdf/components").then((mod) => ({
    default: mod.PdfAnnotationPage,
  })),
) as React.LazyExoticComponent<React.ComponentType<PdfAnnotationPageProps>>;

// Configure PDF.js worker from the version-pinned CDN (client-side only).
// Shared helper from doodl-pdf-react — avoids bundler issues + version drift.
if (typeof window !== "undefined") {
  import("@n-uf/doodl-react-pdf/components").then((mod) => {
    mod.configureDefaultPdfWorker();
  });
}

/**
 * react-pdf 11 suspends while a PDF loads and sends a failure to the nearest
 * Error Boundary, and then ignores `loading` / `error`. Here the document shows
 * its own loading and error text and keeps the page up across page changes, so
 * it asks for the component's own loading and error behaviour (the only one
 * react-pdf 10 has; it ignores the prop). Spread, as react-pdf 10's `Document`
 * props have no `suspense`.
 */
const DOCUMENT_OWN_LOADING = { suspense: false };

export interface PdfContentProps {
  /** PDF source - URL string or File object */
  pdfSource: PdfSource;
  /**
   * The document of the annotations (`usePdfAnnotations().doc`): the tool, the
   * styles, the undo and the shapes of all pages are in it
   */
  doc: DoodlDocument<AnnotationShape>;
  /** Current scale (controlled by parent) */
  scale: number;
  /** Theme tokens */
  tokens: ThemeTokens;
  /** Dark mode flag */
  isDark: boolean;
  /** View mode: "single" (one page) or "scroll" (all pages) */
  viewMode?: PdfViewMode;
  /** Current page number (1-indexed, controlled by parent) - used in single mode */
  currentPage?: number;
  /** Callback when page changes */
  onPageChange?: (page: number) => void;
  /** The view of the page (single mode only) */
  viewRef?: React.Ref<PageView<AnnotationShape>>;
  /** Callback when PDF dimensions are known */
  onDimensionsChange?: (
    dimensions: { width: number; height: number } | null,
  ) => void;
  /** Callback when PDF loads successfully */
  onPdfLoad?: (numPages: number) => void;
  /** Callback when text layer element changes (for text extraction) */
  onTextLayerChange?: (element: HTMLElement | null) => void;
  /** Show inline page navigator above PDF (default: false) - single mode only */
  showInlineNavigator?: boolean;
  /** Gap between pages in scroll mode (default: 8) */
  pageGap?: number;
  /** Join a new text markup with those it touches (default: true) */
  mergeHighlights?: boolean;
}

// =============================================================================
// THEMED PAGE WRAPPER (SCROLL MODE)
// =============================================================================

interface ThemedPageProps extends PdfAnnotationPageProps {
  tokens: ThemeTokens;
  isDark: boolean;
}

/**
 * Themed wrapper for PdfAnnotationPage with page number badge
 */
function ThemedPage({
  tokens,
  isDark,
  ...page
}: ThemedPageProps): React.ReactElement {
  return (
    <div className="relative flex flex-col items-center">
      {/* Page number badge */}
      <div
        className={`absolute -top-3 left-1/2 -translate-x-1/2 z-30 px-2 py-0.5 text-[9px] tracking-wider
          ${isDark ? "bg-zinc-800 text-zinc-400" : "bg-stone-200 text-stone-600"}
          border ${tokens.border} rounded-sm`}
      >
        {page.pageNumber}
      </div>

      <PdfAnnotationPage {...page} />
    </div>
  );
}

// =============================================================================
// MAIN COMPONENT
// =============================================================================

export function PdfContent({
  pdfSource,
  doc,
  scale,
  tokens,
  isDark,
  viewMode = "single",
  currentPage: controlledPage,
  onPageChange,
  viewRef,
  onDimensionsChange,
  onPdfLoad,
  onTextLayerChange,
  showInlineNavigator = false,
  pageGap = 8,
  mergeHighlights = true,
}: PdfContentProps): React.ReactElement {
  const [numPages, setNumPages] = useState(0);

  // Internal page state (used if not controlled)
  const [internalPage, setInternalPage] = useState(1);
  const currentPage = controlledPage ?? internalPage;

  // Undo and the keys are for the page that is shown (a document knows a page once the PDF is loaded)
  useEffect(() => {
    if (viewMode === "single") doc.setActivePage(pdfPageId(currentPage));
  }, [doc, viewMode, currentPage, numPages]);

  // Page numbers array for scroll mode
  const pageNumbers = useMemo(
    () => Array.from({ length: numPages }, (_, i) => i + 1),
    [numPages],
  );

  // Handle PDF load
  const handlePdfLoadSuccess = useCallback(
    ({ numPages: pages }: { numPages: number }) => {
      setNumPages(pages);
      for (let page = 1; page <= pages; page++) {
        const pageId = pdfPageId(page);
        if (!doc.pageIds.includes(pageId)) doc.setPage(pageId);
      }
      onPdfLoad?.(pages);
    },
    [doc, onPdfLoad],
  );

  // Page navigation
  const goToPage = useCallback(
    (page: number) => {
      const clampedPage = Math.max(1, Math.min(page, numPages));
      if (!Number.isInteger(clampedPage) || clampedPage === currentPage) return;

      if (onPageChange) {
        onPageChange(clampedPage);
      } else {
        setInternalPage(clampedPage);
      }
    },
    [numPages, currentPage, onPageChange],
  );

  const prevPage = useCallback(() => {
    goToPage(currentPage - 1);
  }, [currentPage, goToPage]);

  const nextPage = useCallback(() => {
    goToPage(currentPage + 1);
  }, [currentPage, goToPage]);

  // Keyboard navigation (single mode only)
  useEffect(() => {
    if (viewMode !== "single") return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't intercept while the user is typing in a field or contentEditable,
      // or a key that has done something
      if (e.defaultPrevented || isEditableKeyEvent(e)) return;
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

  // No PDF loaded state
  if (!pdfSource) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className={`text-center ${tokens.textDim}`}>
          <div className="text-4xl mb-4 opacity-30">◇</div>
          <div className="text-[10px] tracking-wider">NO PDF LOADED</div>
        </div>
      </div>
    );
  }

  const pdfLoadingFallback = (
    <div
      className={`flex items-center justify-center p-8 ${tokens.textMuted}`}
    >
      Loading PDF...
    </div>
  );

  const pdfDocument = (pages: React.ReactNode) => (
    <Suspense fallback={pdfLoadingFallback}>
      <ReactPdfDocument
        file={pdfSource}
        onLoadSuccess={handlePdfLoadSuccess}
        loading={pdfLoadingFallback}
        error={
          <div className="flex items-center justify-center p-8 text-red-500">
            Failed to load PDF
          </div>
        }
        {...DOCUMENT_OWN_LOADING}
      >
        {pages}
      </ReactPdfDocument>
    </Suspense>
  );
  const pageProps = { doc, scale, mergeHighlights, className: "shadow-lg" };

  // Scroll mode: show all pages in scrollable container
  if (viewMode === "scroll") {
    return (
      <div className="flex flex-col items-center py-4 px-4">
        {pdfDocument(
          <div className="flex flex-col items-center" style={{ gap: pageGap }}>
            {pageNumbers.map((page) => (
              <ThemedPage
                key={page}
                {...pageProps}
                pageNumber={page}
                onDimensionsChange={page === 1 ? onDimensionsChange : undefined}
                tokens={tokens}
                isDark={isDark}
              />
            ))}
          </div>,
        )}
      </div>
    );
  }

  // Single page mode
  return (
    <div className="flex flex-col items-center justify-center min-h-full p-4">
      {/* Page navigation bar (controlled by showInlineNavigator prop) */}
      {showInlineNavigator && numPages > 1 && (
        <div
          className={`flex items-center gap-3 mb-4 px-4 py-2 ${
            isDark ? "bg-zinc-900/80" : "bg-stone-100/80"
          } backdrop-blur-sm rounded-sm border ${tokens.border}`}
        >
          <button
            onClick={prevPage}
            disabled={currentPage <= 1}
            className={`px-2 py-1 text-[10px] tracking-wider transition-colors
              ${
                currentPage <= 1
                  ? `${tokens.textDimmer} cursor-not-allowed`
                  : `${tokens.textMuted} hover:${tokens.text}`
              }`}
            title="Previous page (←)"
            type="button"
          >
            ◀ PREV
          </button>

          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={numPages}
              value={currentPage}
              onChange={(e) => goToPage(parseInt(e.target.value, 10))}
              className={`w-12 px-2 py-1 text-[10px] text-center ${tokens.input} border ${tokens.border}
                focus:outline-none focus:border-amber-500/50`}
            />
            <span className={`text-[10px] ${tokens.textDim}`}>
              / {numPages}
            </span>
          </div>

          <button
            onClick={nextPage}
            disabled={currentPage >= numPages}
            className={`px-2 py-1 text-[10px] tracking-wider transition-colors
              ${
                currentPage >= numPages
                  ? `${tokens.textDimmer} cursor-not-allowed`
                  : `${tokens.textMuted} hover:${tokens.text}`
              }`}
            title="Next page (→)"
            type="button"
          >
            NEXT ▶
          </button>
        </div>
      )}

      {/* PDF Document */}
      <div className="flex justify-center shrink-0">
        {pdfDocument(
          <PdfAnnotationPage
            key={`page-${currentPage}`}
            {...pageProps}
            pageNumber={currentPage}
            onDimensionsChange={onDimensionsChange}
            onTextLayerChange={onTextLayerChange}
            viewRef={viewRef}
          />,
        )}
      </div>

      {/* Page indicator (shows even for single-page when navigation bar hidden) */}
      {numPages > 0 && numPages === 1 && (
        <div className={`mt-4 text-[10px] ${tokens.textDim} tracking-wider`}>
          PAGE 1 / 1
        </div>
      )}
    </div>
  );
}
