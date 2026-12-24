"use client";

/**
 * PageAnnotationLayer - React component for multi-page document annotation overlay
 *
 * Renders a canvas overlay for drawing annotations on a document page.
 * Manages Doodl instance lifecycle and coordinate transformation.
 *
 * Uses CanvasPool for efficient canvas reuse during scroll/virtualization.
 * Canvases are DPR-aware for crisp Retina rendering.
 *
 * The text tool opens the inline text editor on the page (the same one
 * `<Doodl>` has): a click places new text, a double-click edits placed text.
 */

import {
  DEFAULT_SHAPE_STYLE,
  getShapeCreationBehavior,
  getToolColor,
  getToolCursor,
  getToolTargetShape,
  registerBuiltinShapes,
  type ActivationAnimationType,
  type DoodlOptions,
  type DrawShape,
  type DrawTool,
  type ShapeStyle,
  type TextStyle,
} from "@n-uf/doodl";

// Annotation viewers always need first-party shape modules (rect, etc.).
registerBuiltinShapes();
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { annotationCanvasPool } from "./canvas-pool";
import {
  createPageAnnotationController,
  type PageAnnotationController,
} from "./page-annotation-controller";
import { initialTextStyle } from "./text-style";
import { useTextEditing } from "./use-text-editing";
import { syncedOf, useTextStyleSync } from "./use-text-style-sync";

/**
 * Compare two shape arrays for equality (id + geometry/style payload).
 * ID-only compare would skip style/behavior updates from controlled props.
 */
function areShapeArraysEqual(a: DrawShape[], b: DrawShape[]): boolean {
  if (a.length !== b.length) return false;
  if (a.length === 0) return true;

  for (let i = 0; i < a.length; i++) {
    const left = a[i];
    const right = b[i];
    if (left === right) continue;
    if (left?.id !== right?.id) return false;
    if (JSON.stringify(left) !== JSON.stringify(right)) return false;
  }
  return true;
}

/**
 * What the canvas does with pointer events for a tool: the tool's own setting
 * (the marker leaves them to the text layer below), and with the Text tool none,
 * as the editor's overlay takes the click (not on a read-only layer).
 */
function canvasPointerEvents(
  tool: DrawTool,
  readOnly: boolean
): "auto" | "none" {
  if (tool === "text" && !readOnly) return "none";
  const targetShape = getToolTargetShape(tool);
  const creationBehavior = targetShape
    ? getShapeCreationBehavior(targetShape)
    : null;
  return creationBehavior?.canvasPointerEvents ?? "auto";
}

export interface PageAnnotationLayerProps {
  /** Page width in native units (e.g., PDF points at 72 DPI) */
  pageWidth: number;
  /** Page height in native units */
  pageHeight: number;
  /**
   * Current scale factor. A change (a zoom, a window resize) resizes the canvas
   * in place and redraws it: the selection and the undo history are kept. A
   * change of `pageWidth` or `pageHeight` is another page: the controller is
   * made anew, with a fresh history, and so is toggling `enabled` or `usePool`.
   */
  scale: number;
  /** Ref to text layer element (for text-highlight tool) */
  textLayerRef?: React.RefObject<HTMLElement | null>;
  /** Direct text layer element (alternative to textLayerRef) */
  textLayerElement?: HTMLElement | null;
  /** Shapes in page coordinates */
  shapes?: DrawShape[];
  /** Current tool */
  tool?: DrawTool;
  /** Current style */
  style?: ShapeStyle;
  /**
   * The text style for new text (font family, size, weight, style, alignment,
   * colour, opacity), as `textStyle` of `<Doodl>`: it is applied when the
   * page's controller is made and after that only the fields that changed are
   * sent, so a value set through the controller's `setTextStyle` survives a
   * change of another field. A field left out is left alone, `color` included;
   * `{ color: undefined }` makes new text follow the drawing fill again. Only
   * new text takes it. The library loads no fonts.
   */
  textStyle?: Partial<TextStyle>;
  /** Whether the layer is enabled (mounts canvas; default: true) */
  enabled?: boolean;
  /**
   * Selection-only mode (default: false).
   * Disables draw/edit/drag/resize; pointer selection still works.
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
  /** Merge overlapping text highlight rects (default: true) */
  mergeHighlights?: boolean;
  /** Use canvas pool for reuse (default: true) */
  usePool?: boolean;
  /**
   * Cap on the device pixel ratio the canvas buffer is sized by (default: no
   * cap), the core's `performanceConfig.rendering.maxDevicePixelRatio`. A value
   * below the display's ratio, even below 1, keeps a very large canvas inside
   * a browser's size limits: marks are softer, never wrong. Hit tests and
   * pointer input are in CSS pixels and do not change. A change resizes the
   * canvas buffer in place: the selection and the undo history are kept.
   */
  maxDevicePixelRatio?: number;
  /**
   * Smallest stroke width, in CSS pixels, a stroke is drawn with (default: 0,
   * no floor): the core's `minStrokePx`. A mark drawn at a small `scale` keeps
   * a visible stroke; stored widths are not changed, and a
   * `screenSpaceStroke` stroke keeps its own width. A change redraws the marks
   * in place: the selection and the undo history are kept.
   */
  minStrokePx?: number;
  /**
   * The drawing tools that adjust the selection, the core's
   * `selectionAdjustingTools` option (default `["rect", "ellipse", "polygon",
   * "text"]`): with one of these active, a press on the selection's handles or
   * on a selected mark resizes or moves it instead of drawing; with any other
   * drawing tool a press always draws. `[]`: every tool always draws. A change
   * (compared by the tools it lists, so an inline array does no harm) is
   * applied in place, from the next press on: the selection and the undo
   * history are kept. Dropping the prop keeps the list the page has; the
   * default applies again when the page's controller is made anew. No effect
   * with `readOnly`.
   */
  selectionAdjustingTools?: DoodlOptions["selectionAdjustingTools"];
  /**
   * Your own cursors for the tools, the core's `cursors` option: CSS `cursor`
   * values by tool (`{ rect: "crosshair" }`; a tool left out keeps doodl's), or
   * `false` for the browser's own. It is read when the page's controller is
   * made, not synced afterwards.
   */
  cursors?: DoodlOptions["cursors"];
  /** Callback when shapes change (receives page coordinates) */
  onShapesChange?: (shapes: DrawShape[]) => void;
  /** Callback when the text style for new text changes */
  onTextStyleChange?: (style: TextStyle) => void;
  /** Callback when history state changes */
  onHistoryChange?: (state: { canUndo: boolean; canRedo: boolean }) => void;
  /** Expose controller ref */
  controllerRef?: React.MutableRefObject<PageAnnotationController | null>;
  /** Additional className */
  className?: string;
  /** Additional styles */
  style_?: React.CSSProperties;
}

export const PageAnnotationLayer: React.FC<PageAnnotationLayerProps> = ({
  pageWidth,
  pageHeight,
  scale,
  textLayerRef,
  textLayerElement,
  shapes,
  tool = "select",
  style,
  textStyle,
  enabled = true,
  readOnly = false,
  enablePing = true,
  defaultActivationAnimation = "ping",
  mergeHighlights = true,
  usePool = true,
  maxDevicePixelRatio,
  minStrokePx,
  selectionAdjustingTools,
  cursors,
  onShapesChange,
  onTextStyleChange,
  onHistoryChange,
  controllerRef: externalControllerRef,
  className = "",
  style_,
}) => {
  // Resolve text layer: prefer direct element, fallback to ref
  const resolvedTextLayer = textLayerElement ?? textLayerRef?.current ?? null;
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<PageAnnotationController | null>(null);
  // The `shapes` prop as of the last render: a controller made later (the page
  // size changed, or the layer was disabled and is enabled again) starts from
  // it, not from the shapes of the first render
  const shapesRef = useRef(shapes);
  // The adjusting tools the controller has, as a key (set when it is made, and
  // on each sync)
  const appliedAdjustingToolsRef = useRef(selectionAdjustingTools?.join(","));

  // Refs to store latest callbacks (avoids stale closure issues)
  const onShapesChangeRef = useRef(onShapesChange);
  const onHistoryChangeRef = useRef(onHistoryChange);
  const onTextStyleChangeRef = useRef(onTextStyleChange);
  // The `textStyle` prop as of the last render: a controller made later starts from it
  const textStyleRef = useRef(textStyle);

  // The colour new text gets, for the text tool's cursor. It follows the
  // controller, as a style can also be set on it (its ref), not only by a prop
  const [textColor, setTextColor] = useState(() =>
    getToolColor("text", style, textStyle)
  );

  // The text tool's editor: a click places text, a double-click edits it
  const {
    flush: flushText,
    onDoubleClick,
    overlay,
    editor,
  } = useTextEditing({
    tool,
    scale,
    getCanvas: () => controllerRef.current?.getCanvas() ?? null,
    getShapes: () => controllerRef.current?.getShapes() ?? [],
    getStyle: () =>
      controllerRef.current?.getStyle() ?? style ?? DEFAULT_SHAPE_STYLE,
    getTextStyle: () =>
      controllerRef.current?.getTextStyle() ?? initialTextStyle(textStyle),
    addShape: (shape) => controllerRef.current?.addShape(shape, { asEdit: true }),
    updateShape: (id, updates) => controllerRef.current?.updateShape(id, updates),
    hideShape: (id) => controllerRef.current?.hideShape(id) ?? null,
    showShape: (hidden) => controllerRef.current?.showShape(hidden) ?? true,
    cursor: getToolCursor("text", textColor, cursors),
    // The layer's box does not take pointer events, its children opt in
    overlayStyle: { pointerEvents: "auto" },
    disabled: readOnly,
  });

  // The page goes away (a page change, scroll virtualisation) with an editor
  // open: commit it now, while the editor is still in the DOM and the
  // controller still there, or the typed text (and, with a double-click, the
  // text that was taken off the page to edit it) is lost. A layout cleanup, as
  // those of a parent run before its children's DOM and refs are detached.
  // Also when `enabled` turns off: the layer then renders nothing and the
  // editor's DOM is gone before this cleanup, so the editor falls back to what
  // was last typed.
  useLayoutEffect(() => flushText, [flushText, enabled]);

  // Flag to prevent feedback loop when syncing shapes from props
  const isSyncingFromPropsRef = useRef(false);

  // Keep refs updated
  useEffect(() => {
    onShapesChangeRef.current = onShapesChange;
  }, [onShapesChange]);

  useEffect(() => {
    onHistoryChangeRef.current = onHistoryChange;
  }, [onHistoryChange]);

  useEffect(() => {
    onTextStyleChangeRef.current = onTextStyleChange;
  }, [onTextStyleChange]);

  useEffect(() => {
    textStyleRef.current = textStyle;
  }, [textStyle]);

  useEffect(() => {
    shapesRef.current = shapes;
  }, [shapes]);

  // The `textStyle` prop reaches the controller field by field after it is
  // made. After the callback refs above, so a render that changes both the
  // style and the callback reports to the new callback.
  const syncedTextStyleRef = useTextStyleSync(textStyle, controllerRef);

  // Track text layer offset for canvas positioning
  const [textLayerOffset, setTextLayerOffset] = useState<{
    left: number;
    top: number;
  }>({ left: 0, top: 0 });

  // Computed dimensions (logical CSS pixels)
  const canvasWidth = Math.round(pageWidth * scale);
  const canvasHeight = Math.round(pageHeight * scale);

  // Stable callback wrappers that always call latest version
  const handleShapesChange = useCallback((newShapes: DrawShape[]) => {
    // Don't forward events caused by syncing from props
    if (isSyncingFromPropsRef.current) return;
    onShapesChangeRef.current?.(newShapes);
  }, []);

  const handleHistoryChange = useCallback(
    (state: { canUndo: boolean; canRedo: boolean }) => {
      onHistoryChangeRef.current?.(state);
    },
    []
  );

  const handleTextStyleChange = useCallback((next: TextStyle) => {
    onTextStyleChangeRef.current?.(next);
  }, []);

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

  // Create controller
  useEffect(() => {
    if (!enabled) return;

    const controller = createPageAnnotationController({
      pageWidth,
      pageHeight,
      scale,
      initialShapes: shapesRef.current,
      initialTool: tool,
      initialStyle: style,
      initialTextStyle: textStyleRef.current,
      mergeHighlights,
      readOnly,
      enablePing,
      defaultActivationAnimation,
      maxDevicePixelRatio,
      minStrokePx,
      selectionAdjustingTools,
      cursors,
    });
    const followTextColor = (): void =>
      setTextColor(
        getToolColor("text", controller.getStyle(), controller.getTextStyle())
      );
    followTextColor();
    // It starts from the prop: that is what the prop has been synced to
    syncedTextStyleRef.current = syncedOf(textStyleRef.current);
    // It starts with the prop's tools: that is what they have been synced to
    appliedAdjustingToolsRef.current = selectionAdjustingTools?.join(",");

    // Event listeners - use stable wrappers that call through refs
    controller.on("shapesChange", handleShapesChange);
    controller.on("textStyleChange", handleTextStyleChange);
    controller.on("historyChange", handleHistoryChange);
    controller.on("styleChange", followTextColor);
    controller.on("textStyleChange", followTextColor);

    controllerRef.current = controller;
    if (externalControllerRef) {
      externalControllerRef.current = controller;
    }

    return () => {
      // An editor still open commits into this controller before it goes
      flushText();
      controller.destroy();
      controllerRef.current = null;
      if (externalControllerRef) {
        externalControllerRef.current = null;
      }
    };
    // Only recreate on dimension or enabled change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageWidth, pageHeight, enabled, handleShapesChange, handleHistoryChange]);

  // Acquire canvas from pool and attach to container. A zoom or a size change
  // is not a dependency: the attached canvas is resized in place (the scale
  // effect below), so the engine instance, with its selection and undo
  // history, stays. The text layer is not one either: `setTextLayer` hands the
  // engine a new element, and a new pixel ratio cap or stroke floor goes
  // through the engine's setters. A new controller (the page size changed),
  // `enabled` and `usePool` are dependencies.
  useEffect(() => {
    const container = containerRef.current;
    const controller = controllerRef.current;
    if (!container || !controller || !enabled) return;
    // Read by the attach below (a later change goes to the engine through the
    // effects further down, with no new attach)
    controller.setMaxDevicePixelRatio(maxDevicePixelRatio);
    controller.setMinStrokePx(minStrokePx);

    // Acquire canvas from pool (DPR-aware, GPU-optimized)
    const canvas = usePool
      ? annotationCanvasPool.acquire(canvasWidth, canvasHeight)
      : document.createElement("canvas");

    // Configure non-pooled canvas for DPR
    if (!usePool) {
      const device = window.devicePixelRatio ?? 1;
      const dpr =
        maxDevicePixelRatio !== undefined &&
        Number.isFinite(maxDevicePixelRatio) &&
        maxDevicePixelRatio > 0
          ? Math.min(device, maxDevicePixelRatio)
          : device;
      canvas.width = Math.round(canvasWidth * dpr);
      canvas.height = Math.round(canvasHeight * dpr);
      canvas.style.width = `${canvasWidth}px`;
      canvas.style.height = `${canvasHeight}px`;
    }

    // Block, so no inline line box adds a gap under it (pooled canvases are reused)
    canvas.style.display = "block";

    // Add canvas to DOM
    container.appendChild(canvas);
    canvasRef.current = canvas;

    // Attach controller to canvas
    controller.attach(canvas, resolvedTextLayer ?? undefined);

    // Pointer events by the current tool: a new canvas (a re-attach) may be a
    // pooled one with another tool's value
    canvas.style.pointerEvents = canvasPointerEvents(tool, readOnly);

    return () => {
      // Detach controller
      controller.detach();

      // Remove canvas from DOM
      if (container.contains(canvas)) {
        container.removeChild(canvas);
      }

      // Release canvas back to pool
      if (usePool) {
        annotationCanvasPool.release(canvas);
      }

      canvasRef.current = null;
    };
    // canvasWidth/canvasHeight, the text layer and the pixel ratio and stroke
    // floor are read at attach only (see above)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageWidth, pageHeight, enabled, usePool]);

  // Sync the stroke floor: the engine applies it at once, with the selection
  // and the undo history kept
  useEffect(() => {
    controllerRef.current?.setMinStrokePx(minStrokePx);
  }, [minStrokePx]);

  // Sync the tools that adjust the selection, keyed by the tools the list has
  // (an inline array does nothing). The controller keeps the list for the next
  // attach, and gives it to the engine at once when attached. Only a change is
  // sent: a new controller already has the list it was made with, and the
  // setter redraws. A prop that is left out changes nothing: the engine has no
  // way back to its default list.
  const adjustingToolsKey = selectionAdjustingTools?.join(",");
  useEffect(() => {
    if (!selectionAdjustingTools) return;
    if (appliedAdjustingToolsRef.current === adjustingToolsKey) return;
    appliedAdjustingToolsRef.current = adjustingToolsKey;
    controllerRef.current?.setSelectionAdjustingTools(selectionAdjustingTools);
    // The list is read through its key: a new array with the same tools does nothing
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adjustingToolsKey]);

  // Sync scale and the pixel ratio cap: the attached canvas is resized in place
  // and redrawn, the selection and the undo history are kept. One call for
  // both (a very large canvas has a cap that follows its size): written apart,
  // the new ratio would meet the old size, or the old ratio the new size, and
  // the buffer could pass a browser's limit for a moment.
  useEffect(() => {
    controllerRef.current?.setScaleAndMaxDevicePixelRatio(
      scale,
      maxDevicePixelRatio
    );
    const canvas = canvasRef.current;
    if (canvas && usePool) {
      // The engine sized the pooled canvas (and its ratio, which the cap may
      // have changed); the pool's book-keeping follows
      annotationCanvasPool.resized(canvas, canvasWidth, canvasHeight);
    }
  }, [scale, canvasWidth, canvasHeight, usePool, maxDevicePixelRatio]);

  // Sync tool
  useEffect(() => {
    controllerRef.current?.setTool(tool);
  }, [tool]);

  // Sync readOnly (selection-only)
  useEffect(() => {
    controllerRef.current?.setReadOnly(readOnly);
  }, [readOnly]);

  // Sync enablePing (activation-frame animation)
  useEffect(() => {
    controllerRef.current?.setEnablePing(enablePing);
  }, [enablePing]);

  // Sync default activation animation preset
  useEffect(() => {
    controllerRef.current?.setDefaultActivationAnimation(
      defaultActivationAnimation,
    );
  }, [defaultActivationAnimation]);

  // Sync style
  useEffect(() => {
    if (style) {
      controllerRef.current?.setStyle(style);
    }
  }, [style]);

  // Sync text layer
  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller) return;

    if (resolvedTextLayer) {
      controller.setTextLayer(resolvedTextLayer);
    } else {
      controller.clearTextLayer();
    }
  }, [resolvedTextLayer]);

  // Sync shapes prop to controller when it changes
  // This is critical for multi-page support where shapes array changes per page
  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller) return;

    // Compare with current controller shapes to avoid unnecessary updates
    const currentShapes = controller.getShapes();
    const newShapes = shapes ?? [];

    // Only sync if shapes actually differ (by IDs)
    if (!areShapeArraysEqual(currentShapes, newShapes)) {
      // Set flag to prevent feedback loop - setShapes emits shapesChange
      isSyncingFromPropsRef.current = true;
      controller.setShapes(newShapes);
      isSyncingFromPropsRef.current = false;
    }
  }, [shapes]);

  // Update canvas pointer events when tool changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.style.pointerEvents = canvasPointerEvents(tool, readOnly);
  }, [tool, readOnly]);

  if (!enabled) return null;

  return (
    <div
      ref={containerRef}
      className={className || undefined}
      style={{
        // Inline, not a utility class: the overlay must sit over the page
        // without any stylesheet. The page wrapper must be positioned
        // (PdfAnnotationPage sets `position: relative` itself).
        position: "absolute",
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
      // The pooled canvas is added to this box by hand; its double-click
      // bubbles here (to open placed text in the editor)
      onDoubleClick={onDoubleClick}
    >
      {overlay}
      {editor}
    </div>
  );
};

export default PageAnnotationLayer;
