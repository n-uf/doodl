"use client";

/**
 * DoodleGo - Main Doodl UI composition
 *
 * A complete drawing studio UI that wraps Doodl functionality
 * with tools, style controls, and panels. Supports both canvas and PDF modes.
 *
 * Each mode has one `DoodlDocument`, with an undo for each page. The tool, the
 * styles, the selection, the undo and the shapes are read from it
 * (`useDocument`), and every control changes it.
 */

import type { DoodlDocument, PageSnapshot, RenderConfig, ShapeStyle } from "@n-uf/doodl";
import {
  createAnnotationDocument,
  createAnnotationTools,
  DoodlCanvas,
  setPageShapes,
  useDocument,
  useDocumentKeyboard,
  useDocumentSettings,
  type AnnotationShape,
  type AnnotationToolId,
} from "@n-uf/doodl-react";
import {
  getAnnotationTextLayersByPage,
  PDF_FIT_CYCLE_BUTTON_CLASS,
  PDF_FIT_CYCLE_LABEL_CLASS,
  PDF_FIT_CYCLE_LED_OFF_CLASS,
  PDF_FIT_CYCLE_LED_ON_CLASS,
  PDF_TEXT_LAYER_SELECTOR,
  pdfPageId,
  pdfPageNumber,
  useCyclingFitMode,
  usePdfAnnotations,
  usePdfFind,
  usePdfViewportScale,
  type PdfFitMode,
  type PdfPageShapes,
  type PdfSource,
  type PdfViewMode,
} from "@n-uf/doodl-react-pdf";
import { FindBar } from "@n-uf/doodl-react-pdf/components";
import { organicMarker } from "@n-uf/doodl/shapes";
import { parseState, serializeState } from "@n-uf/doodl/state";
import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { DoodlGoChromeStyles } from "./src/chrome-styles";
import { download, exportPage } from "./src/export-page";
import { useKeyboardShortcuts, useTheme } from "./src/hooks";
import { DEFAULT_MARKER, MarkerPanel, type MarkerConfig } from "./src/studio/marker-panel";
import { GRID_SIZE, TextFrameHandles, useTextFrame } from "./src/studio/text-frame";
import { useDrag } from "./src/studio/use-drag";
import {
  getToolStyle,
  KEYBOARD_SHORTCUTS,
  PDF_KEYBOARD_SHORTCUTS,
  TOOL_DEFINITIONS,
  type Theme,
} from "./src/tokens";
import {
  ArrangeBar,
  CanvasFrame,
  Header,
  Panel,
  PdfContent,
  SegmentedToggle,
  ShapeExplorer,
  ShortcutsList,
  StatusBar,
  StudioZoomControls,
  StyleBar,
  Toolbar,
  ToolbarButton,
  ToolbarDivider,
  ToolSidebar,
  ToolSidebarToggle,
} from "./src/ui-blocks";

// =============================================================================
// TYPES
// =============================================================================

export type DoodleGoMode = "text" | "pdf";

export interface DoodleGoProps {
  /** Initial theme */
  initialTheme?: Theme;
  /** Initial mode */
  initialMode?: DoodleGoMode;
  /** Initial tool */
  initialTool?: AnnotationToolId;
  /** Initial PDF source (URL or File) - defaults to sample PDF */
  initialPdfSource?: PdfSource;
  /**
   * PDF fit mode for the cycle control (and optional auto-apply).
   * Default: `"width"`. Ignored when {@link DoodleGoProps.initialPdfScale}
   * is set and {@link DoodleGoProps.applyInitialFit} is false.
   */
  initialFitMode?: PdfFitMode;
  /**
   * Apply {@link DoodleGoProps.initialFitMode} once the PDF viewport can
   * measure. Default: `false` (scale stays at
   * {@link DoodleGoProps.initialPdfScale} / 1 until the fit control is used).
   */
  applyInitialFit?: boolean;
  /**
   * Fixed initial zoom factor before any fit is applied. Default: `1`.
   * Prefer {@link DoodleGoProps.initialFitMode} +
   * {@link DoodleGoProps.applyInitialFit} for viewport-relative defaults.
   */
  initialPdfScale?: number;
  /**
   * How the shapes are painted. Default: highlights drawn with a marker,
   * `{ markupRenderer: organicMarker() }`, with a panel for the marker's look.
   * `{}` paints them as crisp boxes. Keep the object.
   */
  renderConfig?: RenderConfig;
  /** Callback when shapes change, with the shapes of the page they are on */
  onShapesChange?: (shapes: PageSnapshot<AnnotationShape>) => void;
  /** Callback when mode changes */
  onModeChange?: (mode: DoodleGoMode) => void;
  /** Title */
  title?: string;
  /** Subtitle */
  subtitle?: string;
  /** Custom text layer content (for text mode) */
  textLayerContent?: React.ReactNode;
  /** Custom elements rendered at the start of the toolbar */
  toolbarExtensions?: React.ReactNode;
  /** Hide the mode toggle (if you want external control) */
  hideModeToggle?: boolean;
  /** Join a new text markup with those it touches (default: true) */
  mergeHighlights?: boolean;
  /** Additional class name */
  className?: string;
}

export interface DoodleGoRef {
  /** Load a PDF from URL or File */
  loadPdf: (source: PdfSource) => void;
  /** Open file picker to select PDF */
  openPdfPicker: () => void;
  /** Switch mode */
  setMode: (mode: DoodleGoMode) => void;
  /** Get current mode */
  getMode: () => DoodleGoMode;
  /** The document of the current mode */
  getDocument: () => DoodlDocument<AnnotationShape>;
  /** Canvas undo */
  undo: () => void;
  /** Canvas redo */
  redo: () => void;
  /** Clear all shapes (of the page, where one is shown at a time) */
  clear: () => void;
  /** The document of the current mode as JSON (`@n-uf/doodl/state`) */
  exportJSON: () => string;
  /** Replaces the shapes of the current mode by saved ones. `false`: it is no saved drawing, and nothing is changed. */
  importJSON: (json: string) => boolean;
  /** The marks of the active page as a picture, without what is under them */
  exportPage: (format: "svg" | "png") => Promise<Blob>;
  /** Set active tool */
  setTool: (tool: AnnotationToolId) => void;
  /** Set style */
  setStyle: (style: Partial<ShapeStyle>) => void;
  // PDF Navigation
  /** Go to previous PDF page */
  prevPage: () => void;
  /** Go to next PDF page */
  nextPage: () => void;
  /** Go to specific PDF page */
  goToPage: (page: number) => void;
  /** Get current PDF page */
  getCurrentPage: () => number;
  /** Get total PDF pages */
  getTotalPages: () => number;
  /** Get all PDF annotations as Map */
  getAllAnnotations: () => PdfPageShapes;
}

// =============================================================================
// CONSTANTS
// =============================================================================

const MODE_OPTIONS: { value: DoodleGoMode; label: string }[] = [
  { value: "pdf", label: "PDF" },
  { value: "text", label: "TEXT" },
];

// Default PDF - same as original showcase
const DEFAULT_PDF_SOURCE =
  "/AtlasFinancialSystems-BlueForgeSoftwareEng-SoftwareDevelopmentAgreement-SAMPLE_XL.pdf";

/** The one page of the text mode's document */
const TEXT_PAGE = "main";
/** Where the explorer reads the text mode's words */
const TEXT_LAYER_CLASS = "doodl-go-text-layer";

// =============================================================================
// COMPONENT
// =============================================================================

export const DoodleGo = forwardRef<DoodleGoRef, DoodleGoProps>(
  (
    {
      initialTheme = "dark",
      initialMode = "text",
      initialTool = "select",
      initialPdfSource = DEFAULT_PDF_SOURCE,
      initialFitMode = "width",
      applyInitialFit = false,
      initialPdfScale = 1,
      renderConfig: givenRenderConfig,
      onShapesChange,
      onModeChange,
      title = "DOODL",
      subtitle = "STUDIO.v1",
      textLayerContent,
      toolbarExtensions,
      hideModeToggle = false,
      mergeHighlights = true,
      className = "",
    },
    ref,
  ) => {
    const {
      tokens: t,
      accent,
      isDark,
      toggle: toggleTheme,
    } = useTheme(initialTheme);

    const rootRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const canvasContainerRef = useRef<HTMLDivElement>(null);

    const [mode, setModeState] = useState<DoodleGoMode>(initialMode);
    const [pdfSource, setPdfSource] = useState<PdfSource>(initialPdfSource);

    // --- The documents ------------------------------------------------------

    // The studio sets the style with the tool, so its tools draw in the document's style
    const [initial] = useState(() => ({
      tool: initialTool,
      style: getToolStyle(initialTool),
      history: { mode: "per-page" as const },
    }));
    const [textDoc] = useState(() =>
      createAnnotationDocument({ ...initial, tools: createAnnotationTools({ colors: "document" }) }),
    );
    const pdf = usePdfAnnotations({ ...initial, toolColors: "document" });
    const pdfDoc = pdf.doc;
    const doc = mode === "text" ? textDoc : pdfDoc;
    const { tool: activeTool, style: currentStyle, selection, history, pages } = useDocument(doc);

    const [marker, setMarker] = useState<MarkerConfig>(DEFAULT_MARKER);
    const renderConfig = useMemo<RenderConfig>(
      () => givenRenderConfig ?? { markupRenderer: organicMarker(marker) },
      [givenRenderConfig, marker],
    );
    useDocumentSettings(textDoc, { renderConfig });
    useDocumentSettings(pdfDoc, { renderConfig });

    const getRoot = useCallback(() => rootRef.current, []);
    useDocumentKeyboard(doc, getRoot);

    const onShapesChangeRef = useRef(onShapesChange);
    useLayoutEffect(() => {
      onShapesChangeRef.current = onShapesChange;
    });
    useEffect(
      () =>
        doc.on("change", ({ pageIds }) => {
          for (const pageId of pageIds) onShapesChangeRef.current?.(doc.getPageSnapshot(pageId));
        }),
      [doc],
    );

    const shapeCount = useMemo(
      () => [...pages.values()].reduce((sum, shapes) => sum + shapes.length, 0),
      [pages],
    );

    // The document as text, which can be edited and imported until the next change
    const [stateJson, setStateJson] = useState("{}");
    useEffect(() => {
      setStateJson(JSON.stringify(serializeState(doc), null, 2));
      // (`pages` is another object when a shape changes)
    }, [doc, pages]);

    // --- Panels -------------------------------------------------------------

    const [showData, setShowData] = useState(true);
    const [showMarker, setShowMarker] = useState(false);
    const [showExplorer, setShowExplorer] = useState(true);
    const [rightPanelWidth, setRightPanelWidth] = useState(256); // Default w-64 = 256px
    const { isDragging: isResizingPanel, begin: beginPanelResize } = useDrag();

    // --- PDF ----------------------------------------------------------------

    const [pdfDimensions, setPdfDimensions] = useState<{
      width: number;
      height: number;
    } | null>(null);
    const pdfViewport = usePdfViewportScale({
      pageSize: pdfDimensions,
      containerRef: canvasContainerRef,
      initialScale: initialPdfScale,
    });
    const { scale: pdfScale, zoomIn, zoomOut, resetZoom } = pdfViewport;
    const {
      descriptor: fitDescriptor,
      nextDescriptor: fitNextDescriptor,
      canFit: canFitPdf,
      isActive: fitIsActive,
      cycleFit: handleCycleFit,
    } = useCyclingFitMode(pdfViewport, {
      initialMode: initialFitMode,
      applyInitialFit,
    });
    const fitCycleTitle =
      fitDescriptor.mode === fitNextDescriptor.mode
        ? `${fitDescriptor.title} — click to apply`
        : `${fitDescriptor.title} — click for ${fitNextDescriptor.label.toLowerCase()}`;
    const [pdfCurrentPage, setPdfCurrentPage] = useState(1);
    const [pdfTotalPages, setPdfTotalPages] = useState(0);
    const [pdfViewMode, setPdfViewMode] = useState<PdfViewMode>("scroll");
    const [showFindBar, setShowFindBar] = useState(false);

    // Find-in-PDF: searches whichever pages are currently mounted — the
    // current page in "single" mode, all pages in "scroll" mode
    // (PdfContent renders every page there, no virtualization yet).
    const findPages = useMemo(
      () =>
        pdfViewMode === "single"
          ? [pdfCurrentPage]
          : Array.from({ length: pdfTotalPages }, (_, i) => i + 1),
      [pdfViewMode, pdfCurrentPage, pdfTotalPages],
    );
    const getFindTextLayer = useCallback((page: number): HTMLElement | null => {
      const container = canvasContainerRef.current;
      if (!container) return null;
      const layers = getAnnotationTextLayersByPage(
        PDF_TEXT_LAYER_SELECTOR,
        container,
      );
      return layers.get(page) ?? null;
    }, []);
    const getFindScale = useCallback(() => pdfScale, [pdfScale]);
    const pdfFind = usePdfFind({
      doc: pdfDoc,
      pages: findPages,
      getTextLayer: getFindTextLayer,
      getScale: getFindScale,
    });

    /** Shows a page: turns to it, or scrolls it into view. */
    const showPage = useCallback(
      (page: number) => {
        if (pdfViewMode === "single") {
          setPdfCurrentPage(page);
          return;
        }
        canvasContainerRef.current
          ?.querySelector<HTMLElement>(`[data-page-number="${page}"]`)
          ?.scrollIntoView({
            behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
            block: "center",
          });
      },
      [pdfViewMode],
    );
    useEffect(() => {
      if (mode === "pdf" && pdfFind.activeMatch) showPage(pdfFind.activeMatch.page);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- fires once per locateToken bump
    }, [pdfFind.locateToken]);

    // --- Text mode ----------------------------------------------------------

    // Canvas dimensions - responsive to container, snapped to grid
    const [canvasSize, setCanvasSize] = useState({ width: 800, height: 560 });
    const { frame, beginResize } = useTextFrame(canvasSize);

    // Measure canvas container and update dimensions (snap to grid)
    useLayoutEffect(() => {
      const container = canvasContainerRef.current;
      if (!container || mode !== "text") return;

      const updateSize = (): void => {
        const rect = container.getBoundingClientRect();
        // Snap to grid (round down to nearest grid cell)
        const width = Math.floor(rect.width / GRID_SIZE) * GRID_SIZE;
        const height = Math.floor(rect.height / GRID_SIZE) * GRID_SIZE;
        // Minimum size
        const finalWidth = Math.max(width, GRID_SIZE * 10); // min 400px
        const finalHeight = Math.max(height, GRID_SIZE * 8); // min 320px
        setCanvasSize((was) =>
          was.width === finalWidth && was.height === finalHeight ? was : { width: finalWidth, height: finalHeight },
        );
      };

      updateSize();

      const resizeObserver = new ResizeObserver(updateSize);
      resizeObserver.observe(container);

      return () => resizeObserver.disconnect();
    }, [mode]);

    // --- What the controls do -----------------------------------------------

    const handleModeChange = useCallback(
      (newMode: DoodleGoMode) => {
        setModeState(newMode);
        onModeChange?.(newMode);
      },
      [onModeChange],
    );

    /** The style each tool was used with last */
    const toolStyles = useRef(new Map<string, ShapeStyle>());
    const handleToolChange = useCallback(
      (tool: AnnotationToolId) => {
        for (const one of [textDoc, pdfDoc]) {
          one.setTool(tool);
          one.setStyle(toolStyles.current.get(tool) ?? getToolStyle(tool));
        }
        if (tool === "text-highlight") setShowMarker(true);
      },
      [textDoc, pdfDoc],
    );

    const handleStyleChange = useCallback(
      (updates: Partial<ShapeStyle>) => {
        const { style, tool } = doc.getSnapshot();
        const next = { ...style, ...updates };
        if (tool) toolStyles.current.set(tool, next);
        for (const one of [textDoc, pdfDoc]) one.setStyle(next);
      },
      [doc, textDoc, pdfDoc],
    );

    const handleUndo = useCallback(() => void doc.undo(), [doc]);
    const handleRedo = useCallback(() => void doc.redo(), [doc]);

    const { clearAllAnnotations, importAnnotations } = pdf;
    const handleClear = useCallback(() => {
      if (mode === "pdf" && pdfViewMode === "scroll") clearAllAnnotations();
      else setPageShapes(doc, mode === "text" ? TEXT_PAGE : pdfPageId(pdfCurrentPage), [], { origin: "user" });
    }, [doc, mode, pdfViewMode, pdfCurrentPage, clearAllAnnotations]);

    const exportJSON = useCallback(() => JSON.stringify(serializeState(doc), null, 2), [doc]);
    const importJSON = useCallback(
      (json: string): boolean => {
        if (mode === "pdf") return importAnnotations(json);
        try {
          const { state } = parseState(json, textDoc.schema);
          setPageShapes(textDoc, TEXT_PAGE, state.pages.flatMap(({ shapes }) => shapes), { origin: "host" });
          textDoc.clearHistory();
          return true;
        } catch {
          return false;
        }
      },
      [mode, importAnnotations, textDoc],
    );

    const handleDownload = useCallback(
      async (format: "svg" | "png") => {
        const { activePageId } = doc.getSnapshot();
        const name = mode === "pdf" ? `doodl-page-${activePageId}` : "doodl";
        download(await exportPage(doc, format, activePageId), `${name}.${format}`);
      },
      [doc, mode],
    );

    // PDF page navigation handlers
    const handleGoToPage = useCallback(
      (page: number) => {
        setPdfCurrentPage(Math.max(1, Math.min(page, pdfTotalPages)));
      },
      [pdfTotalPages],
    );
    const handlePrevPage = useCallback(() => handleGoToPage(pdfCurrentPage - 1), [handleGoToPage, pdfCurrentPage]);
    const handleNextPage = useCallback(() => handleGoToPage(pdfCurrentPage + 1), [handleGoToPage, pdfCurrentPage]);

    const handlePdfLoad = useCallback((numPages: number) => {
      setPdfTotalPages(numPages);
      setPdfCurrentPage(1);
    }, []);

    // File picker handler
    const handleFileSelect = useCallback(
      (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file && file.type === "application/pdf") {
          setPdfSource(file);
          handleModeChange("pdf");
        }
        // Reset input
        if (fileInputRef.current) {
          fileInputRef.current.value = "";
        }
      },
      [handleModeChange],
    );

    // Open PDF picker
    const openPdfPicker = useCallback(() => {
      fileInputRef.current?.click();
    }, []);

    // Keyboard shortcuts
    useKeyboardShortcuts({ onToolChange: handleToolChange });

    // Imperative handle
    useImperativeHandle(
      ref,
      () => ({
        loadPdf: (source: PdfSource) => {
          setPdfSource(source);
          if (source) {
            handleModeChange("pdf");
          }
        },
        openPdfPicker,
        setMode: handleModeChange,
        getMode: () => mode,
        getDocument: () => doc,
        undo: handleUndo,
        redo: handleRedo,
        clear: handleClear,
        exportJSON,
        importJSON,
        exportPage: (format) => exportPage(doc, format),
        setTool: handleToolChange,
        setStyle: handleStyleChange,
        // PDF Navigation
        prevPage: handlePrevPage,
        nextPage: handleNextPage,
        goToPage: handleGoToPage,
        getCurrentPage: () => pdfCurrentPage,
        getTotalPages: () => pdfTotalPages,
        getAllAnnotations: () => pdf.annotations,
      }),
      [
        mode,
        doc,
        pdfTotalPages,
        pdf.annotations,
        pdfCurrentPage,
        handleModeChange,
        handleUndo,
        handleRedo,
        handleClear,
        exportJSON,
        importJSON,
        handleToolChange,
        handleStyleChange,
        handlePrevPage,
        handleNextPage,
        handleGoToPage,
        openPdfPicker,
      ],
    );

    // Status bar items
    const statusItems = [
      { label: "MODE", value: mode.toUpperCase() },
      { label: "TOOL", value: (activeTool ?? "none").toUpperCase() },
      { label: "OBJECTS", value: shapeCount },
      ...(mode === "pdf" && pdfTotalPages > 0 && pdfViewMode === "single"
        ? [{ label: "PAGE", value: `${pdfCurrentPage}/${pdfTotalPages}` }]
        : []),
      ...(mode === "pdf" && pdfViewMode === "scroll"
        ? [{ label: "VIEW", value: "SCROLL" }]
        : []),
      ...(mode === "pdf" && pdfScale !== 1
        ? [{ label: "SCALE", value: `${Math.round(pdfScale * 100)}%` }]
        : []),
    ];

    // Default text layer content
    const defaultTextContent = (
      <div className="max-w-[700px]">
        <h2
          className={`text-sm font-bold mb-4 ${isDark ? "text-zinc-300" : "text-stone-700"} tracking-wide`}
        >
          {"// SAMPLE DOCUMENT"}
        </h2>
        <p className="mb-4 text-xs">
          This is a sample text layer demonstrating the text highlight feature.
          Select the <span className={accent.text}>MARK [M]</span> tool and drag
          to select any text. The selected text will be highlighted with a
          marker effect on the canvas overlay.
        </p>
        <p className="mb-4 text-xs">
          Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do
          eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad
          minim veniam, quis nostrud exercitation ullamco laboris.
        </p>
        <p className="mb-4 text-xs">
          Duis aute irure dolor in reprehenderit in voluptate velit esse cillum
          dolore eu fugiat nulla pariatur. Excepteur sint occaecat cupidatat non
          proident.
        </p>
        <div className={`mt-6 pt-4 border-t ${t.border}`}>
          <div className={`text-[10px] ${t.textDimmer} tracking-wider mb-2`}>
            FEATURES:
          </div>
          <ul className={`text-xs ${t.textDim} space-y-1`}>
            <li>→ Highlight, underline and strike out passages</li>
            <li>→ Add annotations and notes</li>
            <li>→ Draw shapes and arrows to emphasize</li>
            <li>→ Export as JSON, SVG or PNG</li>
          </ul>
        </div>
      </div>
    );

    // Dimension labels for the PDF's frame
    const widthLabel = pdfDimensions
      ? `${Math.round(pdfDimensions.width * pdfScale)}px`
      : "...";
    const heightLabel = pdfDimensions
      ? `${Math.round(pdfDimensions.height * pdfScale)}px`
      : "...";

    return (
      <div
        ref={rootRef}
        className={`doodl-go h-screen flex flex-col ${t.bg} ${t.text} font-mono ${t.selection} transition-colors duration-300 overflow-hidden ${className}`}
      >
        <DoodlGoChromeStyles />
        {/* Hidden file input */}
        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf"
          onChange={handleFileSelect}
          className="hidden"
        />

        {/* Grid background - fixed overlay */}
        <div
          className="fixed inset-0 opacity-[0.03] pointer-events-none"
          style={{
            backgroundImage: `
              linear-gradient(to right, ${t.gridColor} 1px, transparent 1px),
              linear-gradient(to bottom, ${t.gridColor} 1px, transparent 1px)
            `,
            backgroundSize: "40px 40px",
          }}
        />

        {/* Header */}
        <Header
          title={title}
          subtitle={subtitle}
          tokens={t}
          statusLabel={`${shapeCount.toString().padStart(3, "0")} OBJECTS`}
        >
          <Toolbar>
            {/* Custom toolbar extensions */}
            {toolbarExtensions}
            {toolbarExtensions && <ToolbarDivider tokens={t} />}

            {/* PDF MODE: Page navigation + Zoom controls */}
            {mode === "pdf" && (
              <>
                {/* Page navigation (only in single mode) */}
                {pdfViewMode === "single" && pdfTotalPages > 1 && (
                  <>
                    <ToolbarButton
                      onClick={handlePrevPage}
                      disabled={pdfCurrentPage <= 1}
                      tokens={t}
                      isDark={isDark}
                      title="Previous page (←)"
                    >
                      ◀
                    </ToolbarButton>
                    <button
                      className={`px-2 py-1.5 text-[10px] tracking-wider border-y ${t.border} transition-colors min-w-[60px]`}
                      title="Current page"
                    >
                      {pdfCurrentPage} / {pdfTotalPages}
                    </button>
                    <ToolbarButton
                      onClick={handleNextPage}
                      disabled={pdfCurrentPage >= pdfTotalPages}
                      tokens={t}
                      isDark={isDark}
                      className="mr-2"
                      title="Next page (→)"
                    >
                      ▶
                    </ToolbarButton>
                  </>
                )}

                {/* Zoom controls */}
                <StudioZoomControls
                  scale={pdfScale}
                  onZoomIn={zoomIn}
                  onZoomOut={zoomOut}
                  onZoomReset={resetZoom}
                  tokens={t}
                />
                <ToolbarButton
                  onClick={handleCycleFit}
                  tokens={t}
                  isDark={isDark}
                  active={fitIsActive}
                  className={`mr-2 ${PDF_FIT_CYCLE_BUTTON_CLASS}`}
                  title={fitCycleTitle}
                  disabled={!canFitPdf}
                >
                  <span className={PDF_FIT_CYCLE_LABEL_CLASS}>
                    <span
                      aria-hidden
                      className={
                        fitIsActive
                          ? PDF_FIT_CYCLE_LED_ON_CLASS
                          : PDF_FIT_CYCLE_LED_OFF_CLASS
                      }
                    />
                    {fitDescriptor.label}
                  </span>
                </ToolbarButton>

                {/* View mode toggle */}
                <ToolbarButton
                  onClick={() =>
                    setPdfViewMode(
                      pdfViewMode === "single" ? "scroll" : "single",
                    )
                  }
                  tokens={t}
                  isDark={isDark}
                  title={
                    pdfViewMode === "single"
                      ? "Scroll all pages"
                      : "Single page view"
                  }
                >
                  {pdfViewMode === "single" ? "≡" : "□"}
                </ToolbarButton>

                {/* Find toggle */}
                <ToolbarButton
                  onClick={() => {
                    if (showFindBar) pdfFind.clear();
                    setShowFindBar(!showFindBar);
                  }}
                  tokens={t}
                  isDark={isDark}
                  className="mr-2"
                  title="Find in document"
                >
                  ⌕ FIND
                </ToolbarButton>

                {/* Open PDF button */}
                <ToolbarButton
                  onClick={openPdfPicker}
                  tokens={t}
                  isDark={isDark}
                  className="mr-2"
                  title="Open PDF file"
                >
                  ◈ OPEN
                </ToolbarButton>
              </>
            )}

            {/* Mode toggle */}
            {!hideModeToggle && (
              <>
                <SegmentedToggle
                  options={MODE_OPTIONS}
                  value={mode}
                  onChange={handleModeChange}
                  tokens={t}
                  isDark={isDark}
                />
                <ToolbarDivider tokens={t} />
              </>
            )}

            {/* Theme toggle */}
            <ToolbarButton
              onClick={toggleTheme}
              tokens={t}
              isDark={isDark}
              className="mr-2 min-w-[72px]"
              title={`Switch to ${isDark ? "light" : "dark"} mode`}
            >
              {isDark ? "◐ LIGHT" : "◑ DARK"}
            </ToolbarButton>

            <ToolbarButton
              onClick={handleUndo}
              disabled={!history.canUndo}
              tokens={t}
              isDark={isDark}
              title={history.undoLabel ? `Undo: ${history.undoLabel}` : "Undo"}
            >
              ← UNDO
            </ToolbarButton>
            <ToolbarButton
              onClick={handleRedo}
              disabled={!history.canRedo}
              tokens={t}
              isDark={isDark}
              title={history.redoLabel ? `Redo: ${history.redoLabel}` : "Redo"}
            >
              REDO →
            </ToolbarButton>

            <ToolbarDivider tokens={t} />

            <ToolbarButton
              onClick={handleClear}
              variant="danger"
              tokens={t}
              isDark={isDark}
            >
              CLEAR
            </ToolbarButton>
            <ToolbarButton
              onClick={() => void navigator.clipboard.writeText(exportJSON())}
              variant="success"
              tokens={t}
              isDark={isDark}
              title="Copy the drawing as JSON"
            >
              EXPORT
            </ToolbarButton>
            {(["svg", "png"] as const).map((format) => (
              <ToolbarButton
                key={format}
                onClick={() => void handleDownload(format)}
                variant="success"
                tokens={t}
                isDark={isDark}
                title={`Save the marks of this page as ${format.toUpperCase()}`}
              >
                {format.toUpperCase()}
              </ToolbarButton>
            ))}
          </Toolbar>
        </Header>

        <div className="relative flex flex-1 min-h-0 pb-8">
          {/* Find bar - floats over the PDF canvas area */}
          {mode === "pdf" && showFindBar && (
            <div
              className={`absolute top-2 right-2 z-40 px-2 py-1.5 ${t.surface} border ${t.border} shadow-lg ${t.textDim}`}
            >
              <FindBar
                find={pdfFind}
                placeholder="Find in PDF…"
                inputClassName={t.input}
              />
            </div>
          )}

          {/* Tool sidebar */}
          <ToolSidebar
            tools={TOOL_DEFINITIONS}
            activeTool={activeTool}
            onToolChange={handleToolChange}
            tokens={t}
            accent={accent}
          >
            <ToolSidebarToggle
              label="EXPL"
              active={showExplorer}
              onClick={() => setShowExplorer(!showExplorer)}
              tokens={t}
            />
            <ToolSidebarToggle
              label="DATA"
              active={showData}
              onClick={() => setShowData(!showData)}
              tokens={t}
            />
          </ToolSidebar>

          {/* Main area */}
          <main className="flex-1 flex flex-col min-h-0 overflow-hidden">
            {/* Canvas container - fills available space */}
            <div ref={canvasContainerRef} className="flex-1 relative">
              {/* TEXT MODE */}
              {mode === "text" && (
                <>
                  {/* Doodl canvas with text layer - fills entire area */}
                  <DoodlCanvas
                    doc={textDoc}
                    pageId={TEXT_PAGE}
                    width={canvasSize.width}
                    height={canvasSize.height}
                    keyboard={false}
                    mergeHighlights={mergeHighlights}
                    withTextLayer
                    textLayerClassName={TEXT_LAYER_CLASS}
                    textLayerContent={
                      // Text content positioned absolutely
                      <div
                        data-text-layer="text-mode"
                        className={`absolute p-8 ${t.textMuted} leading-relaxed ${t.surface} border ${t.border} overflow-auto`}
                        style={frame}
                      >
                        {textLayerContent ?? defaultTextContent}
                      </div>
                    }
                  />
                  <TextFrameHandles
                    frame={frame}
                    beginResize={beginResize}
                    tokens={t}
                    accent={accent}
                  />
                </>
              )}

              {/* PDF MODE */}
              {mode === "pdf" && (
                <div className="absolute inset-0 flex items-start justify-center overflow-auto pt-4">
                  <CanvasFrame
                    tokens={t}
                    accent={accent}
                    widthLabel={widthLabel}
                    heightLabel={heightLabel}
                  >
                    <PdfContent
                      pdfSource={pdfSource}
                      doc={pdfDoc}
                      scale={pdfScale}
                      tokens={t}
                      isDark={isDark}
                      viewMode={pdfViewMode}
                      currentPage={pdfCurrentPage}
                      onPageChange={setPdfCurrentPage}
                      onDimensionsChange={setPdfDimensions}
                      onPdfLoad={handlePdfLoad}
                      mergeHighlights={mergeHighlights}
                    />
                  </CanvasFrame>
                </div>
              )}
            </div>

            {/* Style bar */}
            <StyleBar
              style={currentStyle}
              onStyleChange={handleStyleChange}
              tokens={t}
              isDark={isDark}
              className="mt-4"
            >
              <div className={`h-4 w-px ${t.border.replace("border", "bg")}`} />
              <ArrangeBar doc={doc} tokens={t} />
            </StyleBar>
          </main>

          {/* Right panels */}
          <aside
            className={`relative border-l ${t.border} ${t.surfaceAlt} shrink-0`}
            style={{ width: rightPanelWidth }}
          >
            {/* Resize handle */}
            <div
              className={`absolute left-0 top-0 bottom-0 w-1 cursor-ew-resize hover:bg-amber-400/30 transition-colors z-10 ${isResizingPanel ? (isDark ? "bg-amber-400/50" : "bg-orange-500/50") : ""}`}
              onMouseDown={(event) =>
                // (dragging left makes it wider)
                beginPanelResize(event, (dx) =>
                  setRightPanelWidth(Math.max(200, Math.min(rightPanelWidth - dx, 500))),
                )
              }
            />

            {/* Shape Explorer panel */}
            {showExplorer && (
              <ShapeExplorer
                shapes={mode === "text" ? pages.get(TEXT_PAGE) : undefined}
                shapesByPage={mode === "pdf" ? pdf.annotations : undefined}
                textLayerSelector={
                  mode === "pdf" ? PDF_TEXT_LAYER_SELECTOR : `.${TEXT_LAYER_CLASS}`
                }
                selectedIds={selection.ids}
                scale={mode === "pdf" ? pdfScale : 1}
                tokens={t}
                isDark={isDark}
                onShapeSelect={(id) => {
                  const found = doc.locate(id, { ping: { type: "locateFlash" } });
                  const page = found && mode === "pdf" ? pdfPageNumber(found.pageId) : null;
                  if (page) showPage(page);
                }}
                onShapeRemove={(id) => {
                  doc.transact("Delete", (tx) => tx.remove(id), { origin: "user" });
                }}
              />
            )}

            {/* Marker FX panel (a host with its own `renderConfig` paints its own marker) */}
            {showMarker && !givenRenderConfig && (
              <MarkerPanel
                value={marker}
                onChange={setMarker}
                tokens={t}
                isDark={isDark}
              />
            )}

            {/* Data panel */}
            {showData && (
              <Panel
                title="STATE DATA"
                tokens={t}
                action={{
                  label: "IMPORT",
                  onClick: () => {
                    if (!importJSON(stateJson)) alert("Invalid JSON");
                  },
                }}
              >
                <textarea
                  value={stateJson}
                  onChange={(e) => setStateJson(e.target.value)}
                  aria-label="State data"
                  className={`w-full h-48 ${t.input} border ${t.border} p-2 text-[9px] ${t.textDim} resize-none focus:outline-none`}
                  spellCheck={false}
                />
              </Panel>
            )}

            {/* Shortcuts */}
            <ShortcutsList
              shortcuts={
                mode === "pdf"
                  ? [...KEYBOARD_SHORTCUTS, ...PDF_KEYBOARD_SHORTCUTS]
                  : KEYBOARD_SHORTCUTS
              }
              tokens={t}
            />
          </aside>
        </div>

        {/* Status bar */}
        <StatusBar items={statusItems} tokens={t} isDark={isDark} />
      </div>
    );
  },
);

DoodleGo.displayName = "DoodleGo";

export default DoodleGo;
