"use client";

/**
 * PdfAnnotationPage - Single PDF page with annotation overlay
 *
 * Composes:
 * - react-pdf Page component for PDF rendering
 * - PageAnnotationLayer from doodl-react for annotation canvas
 * - Text layer capture for text-highlight tool
 *
 * Text-layer CSS: react-pdf's `TextLayer.css` is imported here so every
 * consumer gets invisible-but-selectable text (`color: transparent`) and
 * absolute positioning (`inset: 0`) matching the PDF canvas. Without it,
 * spans paint as a mis-scaled ghost layer and annotation overlays diverge.
 * `@n-uf/doodl-react`'s text-layer.css (font-size / --total-scale-factor)
 * is pulled in via PageAnnotationLayer.
 *
 * Inside an `AnnotationDocumentProvider` (the `PdfAnnotationViewer` provides one)
 * the page is one page view of the shared document, keyed by `pageId` (default:
 * the page number): the pages share one selection, one undo history, one tool
 * and one keyboard. Without a provider the page keeps a private document, as
 * before.
 */

import {
  registerBuiltinShapes,
  type ActivationAnimationType,
  type DrawShape,
  type DrawTool,
  type ShapeClickEvent,
  type ShapeStyle,
} from "@n-uf/doodl";
import {
  PageAnnotationLayer,
  type PageAnnotationController,
} from "@n-uf/doodl-react";

// PdfAnnotationPage is a common exclusive import path — keep shapes registered
// even when consumers never import from @n-uf/doodl directly.
registerBuiltinShapes();
import React, { useCallback, useEffect, useState } from "react";
import { Page } from "react-pdf";
// Side-effect: transparent, page-sized text layer for find/selection.
import "react-pdf/dist/Page/TextLayer.css";
import { usePdfTextLayer } from "../hooks/use-pdf-text-layer";
import type { PageDimensions, PageRenderResult } from "../types";

// =============================================================================
// TYPES
// =============================================================================

export interface PdfAnnotationPageProps {
  /** Page number (1-indexed) */
  pageNumber: number;
  /**
   * The page's id in the shared annotation document (default: `pageNumber`).
   * Only meaningful inside an `AnnotationDocumentProvider`.
   */
  pageId?: string | number;
  /** Current scale factor */
  scale: number;
  /** Shapes for this page (page coordinates) */
  shapes?: DrawShape[];
  /**
   * Current annotation tool (default: `"select"` without a document). Inside a
   * document the tool belongs to the document: it is set only when this prop is given.
   */
  tool?: DrawTool;
  /** Current annotation style (inside a document, set on it only when given) */
  style?: ShapeStyle;
  /** Whether annotations are enabled (default: true) */
  annotationsEnabled?: boolean;
  /**
   * Selection-only mode (default: false).
   * Disables draw/edit/drag/resize; pointer selection still works.
   * Inside a document it is set on the document only when this prop is given.
   */
  readOnly?: boolean;
  /**
   * Allow activation-frame `ping()` animation (default: true).
   * When false, `ping()` is a no-op (locate/select still work).
   */
  enablePing?: boolean;
  /**
   * Default `ping()` animation when `type` is omitted (default: `"ping"`).
   * Built-ins: `"ping"` | `"locateFlash"` | `"pulse"`.
   */
  defaultActivationAnimation?: ActivationAnimationType;
  /** Merge overlapping text highlight rects (default: true) */
  mergeHighlights?: boolean;
  /**
   * Callback when shapes change. Inside a document it fires only while this page
   * is mounted: listen at the document (`useAnnotationDocument({ onShapesChange })`)
   * to hear changes on unmounted pages too (undo on a far page).
   */
  onShapesChange?: (shapes: DrawShape[]) => void;
  /**
   * Callback when history state changes.
   * @deprecated Inside a document the history belongs to the document: use
   * `useDocumentHistory(doc)` or `useAnnotationDocument({ onHistoryChange })`.
   */
  onHistoryChange?: (state: { canUndo: boolean; canRedo: boolean }) => void;
  /** Callback when a clickable non-selectable mark on this page receives a plain click */
  onShapeClick?: (event: ShapeClickEvent) => void;
  /** Callback when page dimensions are known */
  onDimensionsChange?: (dimensions: PageDimensions) => void;
  /** Callback when page renders successfully */
  onRenderSuccess?: (page: PageRenderResult) => void;
  /** Callback when text layer element is captured */
  onTextLayerChange?: (element: HTMLElement | null) => void;
  /** Controller ref for external access */
  controllerRef?: React.MutableRefObject<PageAnnotationController | null>;
  /** Render text layer (required for text-highlight tool, default: true) */
  renderTextLayer?: boolean;
  /** Render annotation layer from PDF (default: false) */
  renderAnnotationLayer?: boolean;
  /** Additional className for the container */
  className?: string;
  /** Additional style for the container */
  style_?: React.CSSProperties;
}

// =============================================================================
// COMPONENT
// =============================================================================

/**
 * Single PDF page with annotation overlay
 *
 * @example
 * ```tsx
 * <Document file={pdfFile}>
 *   <PdfAnnotationPage
 *     pageNumber={1}
 *     scale={1.5}
 *     tool="text-highlight"
 *     shapes={pageShapes}
 *     onShapesChange={setPageShapes}
 *   />
 * </Document>
 * ```
 */
export const PdfAnnotationPage: React.FC<PdfAnnotationPageProps> = ({
  pageNumber,
  pageId,
  scale,
  shapes,
  tool,
  style,
  annotationsEnabled = true,
  readOnly,
  enablePing = true,
  defaultActivationAnimation = "ping",
  mergeHighlights = true,
  onShapesChange,
  onHistoryChange,
  onShapeClick,
  onDimensionsChange,
  onRenderSuccess,
  onTextLayerChange,
  controllerRef,
  renderTextLayer = true,
  renderAnnotationLayer = false,
  className = "",
  style_,
}) => {
  // The page container and its captured text layer. `refresh` cancels its pending
  // animation frame when the page unmounts (a layer that is gone must not be captured).
  const { containerRef, textLayerElement, refresh } = usePdfTextLayer();
  const [pageDimensions, setPageDimensions] = useState<PageDimensions | null>(
    null
  );

  // Notify parent when text layer changes
  useEffect(() => {
    onTextLayerChange?.(textLayerElement);
  }, [textLayerElement, onTextLayerChange]);

  // Handle page render success
  const handleRenderSuccess = useCallback(
    (page: PageRenderResult) => {
      const dims: PageDimensions = {
        width: page.originalWidth,
        height: page.originalHeight,
      };
      setPageDimensions(dims);

      onDimensionsChange?.(dims);
      onRenderSuccess?.(page);

      // Capture text layer after render
      refresh();
    },
    [onDimensionsChange, onRenderSuccess, refresh]
  );

  // Re-capture text layer when scale prop changes
  useEffect(() => {
    refresh();
  }, [scale, refresh]);

  return (
    <div ref={containerRef} className={`relative ${className}`} style={style_}>
      {/* PDF Page */}
      <Page
        pageNumber={pageNumber}
        scale={scale}
        onRenderSuccess={handleRenderSuccess}
        renderTextLayer={renderTextLayer}
        renderAnnotationLayer={renderAnnotationLayer}
      />

      {/* Annotation Layer */}
      {annotationsEnabled && pageDimensions && (
        <PageAnnotationLayer
          pageId={pageId ?? pageNumber}
          pageWidth={pageDimensions.width}
          pageHeight={pageDimensions.height}
          scale={scale}
          textLayerElement={textLayerElement}
          tool={tool}
          style={style}
          shapes={shapes}
          enabled
          readOnly={readOnly}
          enablePing={enablePing}
          defaultActivationAnimation={defaultActivationAnimation}
          mergeHighlights={mergeHighlights}
          onShapesChange={onShapesChange}
          onHistoryChange={onHistoryChange}
          onShapeClick={onShapeClick}
          controllerRef={controllerRef}
          className="pointer-events-auto"
        />
      )}
    </div>
  );
};

export default PdfAnnotationPage;
