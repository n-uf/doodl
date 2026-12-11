"use client";

/**
 * PageAnnotationLayer - React component for multi-page document annotation overlay
 *
 * Renders a canvas overlay for drawing annotations on a document page.
 *
 * Inside an `AnnotationDocumentProvider` (or with the `document` prop) and with a
 * `pageId`, the layer is one page view of the shared `AnnotationDocument`: the
 * pages share one selection, one history, one tool and one keyboard (see
 * `useAnnotationDocumentRoot`). The page view lives as long as the layer: zoom
 * resizes the canvas in place, so history and selection survive it.
 *
 * Without a provider (or without `pageId`) the layer keeps a private one-page
 * document, as before.
 *
 * Uses CanvasPool for efficient canvas reuse during scroll/virtualization.
 * Canvases are DPR-aware for crisp Retina rendering.
 */

// Import text layer CSS fixes for pdfjs-dist 5.x compatibility
import "./styles/text-layer.css";

import {
  getShapeCreationBehavior,
  getToolTargetShape,
  registerBuiltinShapes,
  type ActivationAnimationType,
  type AnnotationDocument,
  type DrawShape,
  type DrawTool,
  type PageIdInput,
  type ShapeClickEvent,
  type ShapesChangeMeta,
  type ShapeStyle,
} from "@n-uf/doodl";

// Annotation viewers always need first-party shape modules (rect, etc.).
registerBuiltinShapes();
import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { annotationCanvasPool } from "./canvas-pool";
import { useAnnotationDocumentContext } from "./document-annotation/annotation-document-provider";
import { isSameShapeList } from "./document-annotation/shape-utils";
import {
  createPageAnnotationController,
  type PageAnnotationController,
} from "./page-annotation-controller";
import type { PageAnnotationControllerOptions } from "./types";

export interface PageAnnotationLayerProps {
  /**
   * The page's id in the shared document (numbers are normalised with `String`).
   * With a provider (or `document`) the layer joins the document as this page.
   */
  pageId?: PageIdInput;
  /**
   * The shared document to join, when not taken from an `AnnotationDocumentProvider`.
   * Needs `pageId`.
   */
  document?: AnnotationDocument;
  /** Page width in native units (e.g., PDF points at 72 DPI) */
  pageWidth: number;
  /** Page height in native units */
  pageHeight: number;
  /** Current scale factor */
  scale: number;
  /** Ref to text layer element (for text-highlight tool) */
  textLayerRef?: React.RefObject<HTMLElement | null>;
  /** Direct text layer element (alternative to textLayerRef) */
  textLayerElement?: HTMLElement | null;
  /**
   * Shapes in page coordinates. Controlled: a new list is synced to the page
   * (no history entry; inside a document the selection keeps the marks that still
   * exist). Leave it out for an uncontrolled page.
   */
  shapes?: DrawShape[];
  /**
   * Current tool (default `"select"` without a document). Inside a document the
   * tool belongs to the document: it is set only when this prop is given.
   */
  tool?: DrawTool;
  /** Current style (inside a document, set on the document when given) */
  style?: ShapeStyle;
  /** Whether the layer is enabled (mounts canvas; default: true) */
  enabled?: boolean;
  /**
   * Selection-only mode (default: false).
   * Disables draw/edit/drag/resize; pointer selection still works.
   * Inside a document it is set on the document only when this prop is given.
   */
  readOnly?: boolean;
  /**
   * Allow activation-frame `ping()` animation (default: true).
   * When false, `ping()` is a no-op.
   */
  enablePing?: boolean;
  /**
   * Default `ping()` animation when `type` is omitted (default: `"ping"`).
   */
  defaultActivationAnimation?: ActivationAnimationType;
  /**
   * Merge a new text highlight with the highlights it touches, and a selection's own rects (default: true). Read when
   * the engine is made.
   */
  mergeHighlights?: boolean;
  /**
   * The text selection's options, as the engine takes them (`PageAnnotationControllerOptions.selectionOptions`). Its
   * `mergeHighlights` joins only the selection's own rects: `mergeHighlights={false}` with
   * `selectionOptions={{ mergeHighlights: true }}` keeps marks apart and a fresh highlight one rect per line. Read when
   * the engine is made; absent, the engine's defaults.
   */
  selectionOptions?: PageAnnotationControllerOptions["selectionOptions"];
  /** Use canvas pool for reuse (default: true) */
  usePool?: boolean;
  /**
   * Callback when shapes change (receives page coordinates). Once per commit
   * while the layer is mounted; `meta` carries the commit's transaction id and
   * origin (inside a document). A sync from the `shapes` prop is not reported.
   * Changes to a page that is not mounted are heard at the document
   * (`useAnnotationDocument({ onShapesChange })`).
   */
  onShapesChange?: (shapes: DrawShape[], meta?: ShapesChangeMeta) => void;
  /**
   * Callback when history state changes.
   * @deprecated Inside a document the history belongs to the document: every
   * mounted layer reports the same state. Use `useDocumentHistory(doc)` or
   * `useAnnotationDocument({ onHistoryChange })`.
   */
  onHistoryChange?: (state: { canUndo: boolean; canRedo: boolean }) => void;
  /** Callback when this page's share of the selection changes (selected ids) */
  onSelectionChange?: (selectedIds: string[]) => void;
  /** Callback when a clickable non-selectable mark on this page receives a plain click */
  onShapeClick?: (event: ShapeClickEvent) => void;
  /** Expose controller ref */
  controllerRef?: React.MutableRefObject<PageAnnotationController | null>;
  /** Additional className */
  className?: string;
  /** Additional styles */
  style_?: React.CSSProperties;
}

export const PageAnnotationLayer: React.FC<PageAnnotationLayerProps> = ({
  pageId,
  document: documentProp,
  pageWidth,
  pageHeight,
  scale,
  textLayerRef,
  textLayerElement,
  shapes,
  tool,
  style,
  enabled = true,
  readOnly,
  enablePing = true,
  defaultActivationAnimation = "ping",
  mergeHighlights = true,
  selectionOptions,
  usePool = true,
  onShapesChange,
  onHistoryChange,
  onSelectionChange,
  onShapeClick,
  controllerRef: externalControllerRef,
  className = "",
  style_,
}) => {
  // Join the shared document (prop, else provider) when the page has an id.
  const providedDocument = useAnnotationDocumentContext();
  const sharedDocument =
    pageId !== undefined ? (documentProp ?? providedDocument) : null;
  const joinedPageId = pageId !== undefined ? String(pageId) : undefined;

  useEffect(() => {
    if (documentProp && pageId === undefined) {
      console.warn(
        "[doodl] PageAnnotationLayer: `document` needs a `pageId`; the layer keeps its own one-page document."
      );
    }
  }, [documentProp, pageId]);

  // Resolve text layer: prefer direct element, fallback to ref
  const resolvedTextLayer = textLayerElement ?? textLayerRef?.current ?? null;
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<PageAnnotationController | null>(null);

  // The latest props, for effects that must not re-run on every change
  // (declared first: it must be current when the engine effect below runs).
  const latest = useRef({
    pageWidth,
    pageHeight,
    scale,
    shapes,
    tool,
    style,
    readOnly,
    resolvedTextLayer,
    enablePing,
    defaultActivationAnimation,
    mergeHighlights,
    selectionOptions,
  });
  useEffect(() => {
    latest.current = {
      pageWidth,
      pageHeight,
      scale,
      shapes,
      tool,
      style,
      readOnly,
      resolvedTextLayer,
      enablePing,
      defaultActivationAnimation,
      mergeHighlights,
      selectionOptions,
    };
  });

  // Refs to store latest callbacks (avoids stale closure issues)
  const onShapesChangeRef = useRef(onShapesChange);
  const onHistoryChangeRef = useRef(onHistoryChange);
  const onSelectionChangeRef = useRef(onSelectionChange);
  const onShapeClickRef = useRef(onShapeClick);

  // Flag to prevent feedback loop when syncing shapes from props
  const isSyncingFromPropsRef = useRef(false);
  // The last list handed to onShapesChange: a host writing it straight back needs no compare
  const lastEmittedRef = useRef<DrawShape[] | null>(null);

  // Keep refs updated
  useEffect(() => {
    onShapesChangeRef.current = onShapesChange;
  }, [onShapesChange]);

  useEffect(() => {
    onHistoryChangeRef.current = onHistoryChange;
  }, [onHistoryChange]);

  useEffect(() => {
    onSelectionChangeRef.current = onSelectionChange;
  }, [onSelectionChange]);

  useEffect(() => {
    onShapeClickRef.current = onShapeClick;
  }, [onShapeClick]);

  // Track text layer offset for canvas positioning
  const [textLayerOffset, setTextLayerOffset] = useState<{
    left: number;
    top: number;
  }>({ left: 0, top: 0 });

  // Computed dimensions (logical CSS pixels)
  const canvasWidth = Math.round(pageWidth * scale);
  const canvasHeight = Math.round(pageHeight * scale);

  // Stable callback wrappers that always call latest version
  const handleShapesChange = useCallback(
    (newShapes: DrawShape[], meta?: ShapesChangeMeta) => {
      // Don't forward events caused by syncing from props
      if (isSyncingFromPropsRef.current) return;
      lastEmittedRef.current = newShapes;
      onShapesChangeRef.current?.(newShapes, meta);
    },
    []
  );

  const handleHistoryChange = useCallback(
    (state: { canUndo: boolean; canRedo: boolean }) => {
      onHistoryChangeRef.current?.(state);
    },
    []
  );

  const handleSelectionChange = useCallback((ids: string[]) => {
    onSelectionChangeRef.current?.(ids);
  }, []);

  const handleShapeClick = useCallback((event: ShapeClickEvent) => {
    onShapeClickRef.current?.(event);
  }, []);

  // Inside a document the tool and readOnly are the document's (the pointer-events rule follows them)
  const documentTool = useSyncExternalStore(
    useCallback(
      (onChange: () => void) =>
        sharedDocument ? sharedDocument.on("toolChange", onChange) : () => {},
      [sharedDocument]
    ),
    () => sharedDocument?.tool,
    () => undefined
  );
  const documentReadOnly = useSyncExternalStore(
    useCallback(
      (onChange: () => void) =>
        sharedDocument
          ? sharedDocument.on("readOnlyChange", onChange)
          : () => {},
      [sharedDocument]
    ),
    () => sharedDocument?.readOnly,
    () => undefined
  );
  const effectiveReadOnly = sharedDocument
    ? (documentReadOnly ?? readOnly ?? false)
    : (readOnly ?? false);
  const effectiveTool: DrawTool = effectiveReadOnly
    ? "select"
    : sharedDocument
      ? (documentTool ?? tool ?? "select")
      : (tool ?? "select");

  // Compute text layer offset when it changes or when scale changes
  useEffect(() => {
    if (!resolvedTextLayer) {
      setTextLayerOffset({ left: 0, top: 0 });
      return;
    }

    // Get the text layer's offset from its positioned ancestor
    // This ensures our canvas aligns with where the text actually is
    const updateOffset = (): void => {
      const textLayerRect = resolvedTextLayer.getBoundingClientRect();
      const parentRect =
        resolvedTextLayer.offsetParent?.getBoundingClientRect();

      if (parentRect) {
        setTextLayerOffset({
          left: textLayerRect.left - parentRect.left,
          top: textLayerRect.top - parentRect.top,
        });
      }
    };

    // Update initially and on resize
    updateOffset();
    const observer = new ResizeObserver(updateOffset);
    observer.observe(resolvedTextLayer);

    return () => observer.disconnect();
  }, [resolvedTextLayer, scale]);

  // The engine: the controller and its canvas live as long as the layer (or its
  // document, page id or pool setting). Zoom and page-size changes resize them in
  // place (below), so a shared document never loses history or selection.
  useEffect(() => {
    const container = containerRef.current;
    if (!enabled || !container) return;

    const p = latest.current;
    const controller = createPageAnnotationController({
      document: sharedDocument ?? undefined,
      pageId: joinedPageId,
      pageWidth: p.pageWidth,
      pageHeight: p.pageHeight,
      scale: p.scale,
      initialShapes: sharedDocument ? undefined : p.shapes,
      initialTool: p.tool ?? "select",
      initialStyle: p.style,
      mergeHighlights: p.mergeHighlights,
      selectionOptions: p.selectionOptions,
      readOnly: p.readOnly ?? false,
      enablePing: p.enablePing,
      defaultActivationAnimation: p.defaultActivationAnimation,
    });

    // Event listeners - use stable wrappers that call through refs
    controller.on("shapesChange", handleShapesChange);
    controller.on("historyChange", handleHistoryChange);
    controller.on("selectionChange", handleSelectionChange);
    controller.on("shapeClick", handleShapeClick);

    // Controlled marks: the host's list is the page's content (no history, not reported)
    if (sharedDocument && p.shapes !== undefined) {
      controller.setShapes(p.shapes, { origin: "host" });
    }

    // Acquire canvas from pool (DPR-aware, GPU-optimized)
    const width = Math.round(p.pageWidth * p.scale);
    const height = Math.round(p.pageHeight * p.scale);
    const canvas = usePool
      ? annotationCanvasPool.acquire(width, height)
      : document.createElement("canvas");

    // Configure non-pooled canvas for DPR
    if (!usePool) {
      const dpr = window.devicePixelRatio ?? 1;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }

    // Add canvas to DOM and attach the page view to it
    container.appendChild(canvas);
    canvasRef.current = canvas;
    controller.attach(canvas, p.resolvedTextLayer ?? undefined);

    controllerRef.current = controller;
    if (externalControllerRef) {
      externalControllerRef.current = controller;
    }

    return () => {
      // Destroy the controller (and its page view, or standalone engine)
      controller.destroy();
      controllerRef.current = null;
      if (externalControllerRef) {
        externalControllerRef.current = null;
      }

      // Remove canvas from DOM
      if (container.contains(canvas)) {
        container.removeChild(canvas);
      }

      // Release canvas back to pool (reset to a clean canvas)
      if (usePool) {
        annotationCanvasPool.release(canvas);
      }

      canvasRef.current = null;
    };
    // Recreate only when the engine's identity changes; everything else is synced below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, usePool, sharedDocument, joinedPageId, handleShapesChange, handleHistoryChange, handleSelectionChange, handleShapeClick]);

  // Resize in place: page size and zoom (the page view, history and selection stay)
  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller) return;
    controller.setPageSize(pageWidth, pageHeight);
    controller.setScale(scale);
  }, [pageWidth, pageHeight, scale, enabled, usePool, sharedDocument, joinedPageId]);

  // Sync readOnly (selection-only) before tool so toggling readOnly true -> false
  // lets the tool sync below restore the requested tool on standalone controllers.
  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller) return;
    if (readOnly !== undefined) controller.setReadOnly(readOnly);
    else if (!sharedDocument) controller.setReadOnly(false);
  }, [readOnly, enabled, usePool, sharedDocument, joinedPageId]);

  // Sync tool (inside a document: only when the prop is given, the document owns it)
  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller) return;
    if (tool !== undefined) controller.setTool(tool);
    else if (!sharedDocument) controller.setTool("select");
  }, [tool, readOnly, enabled, usePool, sharedDocument, joinedPageId]);

  // Sync enablePing (activation-frame animation)
  useEffect(() => {
    controllerRef.current?.setEnablePing(enablePing);
  }, [enablePing, enabled, usePool, sharedDocument, joinedPageId]);

  // Sync default activation animation preset
  useEffect(() => {
    controllerRef.current?.setDefaultActivationAnimation(
      defaultActivationAnimation,
    );
  }, [defaultActivationAnimation, enabled, usePool, sharedDocument, joinedPageId]);

  // Sync style
  useEffect(() => {
    if (style) {
      controllerRef.current?.setStyle(style);
    }
  }, [style, enabled, usePool, sharedDocument, joinedPageId]);

  // Sync text layer (the canvas stays: pdf.js re-renders its text layer on zoom)
  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller) return;

    if (resolvedTextLayer) {
      controller.setTextLayer(resolvedTextLayer);
    } else {
      controller.clearTextLayer();
    }
  }, [resolvedTextLayer, enabled, usePool, sharedDocument, joinedPageId]);

  // Sync shapes prop to controller when it changes
  // This is critical for multi-page support where shapes array changes per page.
  // Cheap compare: the list this layer just reported answers at once, identical
  // marks answer by identity, only marks that differ are compared field by field.
  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller || shapes === undefined) return;
    if (shapes === lastEmittedRef.current) return;
    if (isSameShapeList(controller.getShapes(), shapes)) return;

    // Set flag to prevent feedback loop - setShapes emits shapesChange
    isSyncingFromPropsRef.current = true;
    try {
      controller.setShapes(shapes, { origin: "host" });
    } finally {
      isSyncingFromPropsRef.current = false;
    }
  }, [shapes, enabled, usePool, sharedDocument, joinedPageId]);

  // Update canvas pointer events when tool changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const targetShape = getToolTargetShape(effectiveTool);
    const creationBehavior = targetShape
      ? getShapeCreationBehavior(targetShape)
      : null;
    const pointerEvents = creationBehavior?.canvasPointerEvents ?? "auto";

    canvas.style.pointerEvents = pointerEvents;
  }, [effectiveTool, enabled, usePool, sharedDocument, joinedPageId]);

  if (!enabled) return null;

  return (
    <div
      ref={containerRef}
      className={`absolute ${className}`}
      style={{
        // Position container to align with text layer
        top: textLayerOffset.top,
        left: textLayerOffset.left,
        // Container dimensions match canvas
        width: canvasWidth,
        height: canvasHeight,
        zIndex: 20,
        // Container itself doesn't intercept events
        pointerEvents: "none",
        ...style_,
      }}
    />
  );
};

export default PageAnnotationLayer;
