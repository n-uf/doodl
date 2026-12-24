"use client";

/**
 * PdfAnnotationPage - Single PDF page with annotation overlay
 *
 * Composes:
 * - react-pdf Page component for PDF rendering
 * - PageAnnotationLayer from doodl-react: a view of the page's shapes in a `DoodlDocument`, tied to the page's
 *   text layer (`bindTextLayer` of `@n-uf/doodl/text-layer`) for the text markup tools
 *
 * Text-layer CSS: react-pdf's `TextLayer.css` is imported here so every
 * consumer gets invisible-but-selectable text (`color: transparent`) and
 * absolute positioning (`inset: 0`) matching the PDF canvas. Without it,
 * spans paint as a mis-scaled ghost layer and annotation overlays diverge.
 * This package's own `styles/text-layer.css` (font-size / --total-scale-factor)
 * is imported below; it is scoped to the `data-doodl-page` wrapper this
 * component renders, so other `.textLayer` elements on the page are left alone.
 *
 * Layout (the wrapper's `position: relative`, the overlay's absolute box) is
 * inline style, so none of it needs Tailwind or any stylesheet.
 */

import type { PageSnapshot } from "@n-uf/doodl";
import { PageAnnotationLayer, type AnnotationShape } from "@n-uf/doodl-react";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Page } from "react-pdf";
// Side-effect: transparent, page-sized text layer for find/selection.
import "react-pdf/dist/Page/TextLayer.css";
// Side-effect: font scaling for the text layer (pdfjs 5 and 6), scoped to [data-doodl-page].
import "../styles/text-layer.css";
import { pdfPageId } from "../pdf-document";
import type { PageDimensions, PageRenderResult, PdfAnnotationBaseProps } from "../types";
import { PDF_TEXT_LAYER_SELECTOR } from "../utils/text-layer-utils";

// =============================================================================
// TYPES
// =============================================================================

export interface PdfAnnotationPageProps extends PdfAnnotationBaseProps {
  /** Page number (1-indexed). In the document the page has the id `pdfPageId(pageNumber)`. */
  pageNumber: number;
  /** Current scale factor */
  scale: number;
  /**
   * Shapes for this page (page coordinates), for a host that keeps them itself. Leave it out with a `doc`: the
   * document has them.
   */
  shapes?: PageSnapshot<AnnotationShape>;
  /** Callback when shapes change */
  onShapesChange?: (shapes: PageSnapshot<AnnotationShape>) => void;
  /** Callback when page dimensions are known */
  onDimensionsChange?: (dimensions: PageDimensions) => void;
  /** Callback when page renders successfully */
  onRenderSuccess?: (page: PageRenderResult) => void;
  /** Callback when text layer element is captured */
  onTextLayerChange?: (element: HTMLElement | null) => void;
  /** Render text layer (required for the text markup tools, default: true) */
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
 * <PdfDocument file={pdfFile}>
 *   <PdfAnnotationPage pageNumber={1} scale={1.5} doc={doc} />
 *   <PdfAnnotationPage pageNumber={2} scale={1.5} doc={doc} />
 * </PdfDocument>
 * ```
 */
export const PdfAnnotationPage: React.FC<PdfAnnotationPageProps> = ({
  pageNumber,
  scale,
  annotationsEnabled = true,
  onDimensionsChange,
  onRenderSuccess,
  onTextLayerChange,
  renderTextLayer = true,
  renderAnnotationLayer = false,
  className = "",
  style_,
  ...layer
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [textLayerElement, setTextLayerElement] = useState<HTMLElement | null>(
    null
  );
  const [pageDimensions, setPageDimensions] = useState<PageDimensions | null>(
    null
  );

  // Notify parent when text layer changes
  useEffect(() => {
    onTextLayerChange?.(textLayerElement);
  }, [textLayerElement, onTextLayerChange]);

  // The text layer is there a frame after the page is
  const captureTextLayer = useCallback(() => {
    requestAnimationFrame(() => {
      const container = containerRef.current;
      if (container) setTextLayerElement(container.querySelector<HTMLElement>(PDF_TEXT_LAYER_SELECTOR));
    });
  }, []);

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
      captureTextLayer();
    },
    [onDimensionsChange, onRenderSuccess, captureTextLayer]
  );

  // Re-capture text layer when scale prop changes
  useEffect(captureTextLayer, [captureTextLayer, scale]);

  return (
    <div
      ref={containerRef}
      data-doodl-page=""
      className={className || undefined}
      style={{ position: "relative", ...style_ }}
    >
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
          {...layer}
          pageId={pdfPageId(pageNumber)}
          pageWidth={pageDimensions.width}
          pageHeight={pageDimensions.height}
          scale={scale}
          textLayerElement={textLayerElement}
        />
      )}
    </div>
  );
};

export default PdfAnnotationPage;
