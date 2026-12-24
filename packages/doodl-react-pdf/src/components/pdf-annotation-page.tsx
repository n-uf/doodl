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
 * This package's own `styles/text-layer.css` (font-size / --total-scale-factor)
 * is imported below; it is scoped to the `data-doodl-page` wrapper this
 * component renders, so other `.textLayer` elements on the page are left alone.
 *
 * Layout (the wrapper's `position: relative`, the overlay's absolute box) is
 * inline style, so none of it needs Tailwind or any stylesheet.
 */

import {
  registerBuiltinShapes,
  type ActivationAnimationType,
  type DoodlOptions,
  type DrawShape,
  type DrawTool,
  type ShapeStyle,
  type TextStyle,
} from "@n-uf/doodl";
import {
  PageAnnotationLayer,
  type PageAnnotationController,
} from "@n-uf/doodl-react";

// PdfAnnotationPage is a common exclusive import path — keep shapes registered
// even when consumers never import from @n-uf/doodl directly.
registerBuiltinShapes();
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Page } from "react-pdf";
// Side-effect: transparent, page-sized text layer for find/selection.
import "react-pdf/dist/Page/TextLayer.css";
// Side-effect: font scaling for the text layer (pdfjs 5 and 6), scoped to [data-doodl-page].
import "../styles/text-layer.css";
import type { PageDimensions, PageRenderResult } from "../types";

// =============================================================================
// TYPES
// =============================================================================

export interface PdfAnnotationPageProps {
  /** Page number (1-indexed) */
  pageNumber: number;
  /** Current scale factor */
  scale: number;
  /** Shapes for this page (page coordinates) */
  shapes?: DrawShape[];
  /** Current annotation tool */
  tool?: DrawTool;
  /** Current annotation style */
  style?: ShapeStyle;
  /**
   * The text style for new text (font family, size, weight, style, alignment,
   * colour, opacity), as `textStyle` of `<Doodl>`. With the Text tool a click
   * on the page opens the inline editor in this style, scaled with the page.
   * Only new text takes it: placed text keeps what it has. A field left out is
   * left alone; `{ color: undefined }` makes new text follow the drawing fill
   * again. The library loads no fonts.
   */
  textStyle?: Partial<TextStyle>;
  /** Callback when the text style for new text changes */
  onTextStyleChange?: (style: TextStyle) => void;
  /** Whether annotations are enabled (default: true) */
  annotationsEnabled?: boolean;
  /**
   * Selection-only mode (default: false).
   * Disables draw/edit/drag/resize; pointer selection still works.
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
   * The drawing tools that adjust the selection (the core's
   * `selectionAdjustingTools`; default `["rect", "ellipse", "polygon",
   * "text"]`): with one of these active, a press on a selected mark or its
   * handles moves or resizes it instead of drawing. `[]`: every tool always
   * draws. See `PageAnnotationLayer`.
   */
  selectionAdjustingTools?: DoodlOptions["selectionAdjustingTools"];
  /**
   * Your own cursors for the tools (the core's `cursors`): CSS `cursor` values
   * by tool, or `false` for the browser's own. See `PageAnnotationLayer`.
   */
  cursors?: DoodlOptions["cursors"];
  /** Callback when shapes change */
  onShapesChange?: (shapes: DrawShape[]) => void;
  /** Callback when history state changes */
  onHistoryChange?: (state: { canUndo: boolean; canRedo: boolean }) => void;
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
  scale,
  shapes,
  tool = "select",
  style,
  textStyle,
  annotationsEnabled = true,
  readOnly = false,
  enablePing = true,
  defaultActivationAnimation = "ping",
  mergeHighlights = true,
  selectionAdjustingTools,
  cursors,
  onShapesChange,
  onTextStyleChange,
  onHistoryChange,
  onDimensionsChange,
  onRenderSuccess,
  onTextLayerChange,
  controllerRef,
  renderTextLayer = true,
  renderAnnotationLayer = false,
  className = "",
  style_,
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
      requestAnimationFrame(() => {
        const container = containerRef.current;
        if (container) {
          const textLayer = container.querySelector(
            ".react-pdf__Page__textContent"
          ) as HTMLElement | null;
          setTextLayerElement(textLayer);
        }
      });
    },
    [onDimensionsChange, onRenderSuccess]
  );

  // Re-capture text layer when scale prop changes
  useEffect(() => {
    requestAnimationFrame(() => {
      const container = containerRef.current;
      if (container) {
        const textLayer = container.querySelector(
          ".react-pdf__Page__textContent"
        ) as HTMLElement | null;
        setTextLayerElement(textLayer);
      }
    });
  }, [scale]);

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
          pageWidth={pageDimensions.width}
          pageHeight={pageDimensions.height}
          scale={scale}
          textLayerElement={textLayerElement}
          tool={tool}
          style={style}
          textStyle={textStyle}
          shapes={shapes}
          enabled
          readOnly={readOnly}
          enablePing={enablePing}
          defaultActivationAnimation={defaultActivationAnimation}
          mergeHighlights={mergeHighlights}
          selectionAdjustingTools={selectionAdjustingTools}
          cursors={cursors}
          onShapesChange={onShapesChange}
          onTextStyleChange={onTextStyleChange}
          onHistoryChange={onHistoryChange}
          controllerRef={controllerRef}
        />
      )}
    </div>
  );
};

export default PdfAnnotationPage;
