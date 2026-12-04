"use client";

/**
 * useDoodl - React hook for managing Doodl lifecycle
 *
 * Provides a simple way to integrate Doodl canvas drawing in React components.
 */

import {
  createDoodl,
  DEFAULT_SHAPE_STYLE,
  type Doodl as DoodlInstance,
  type DoodlOptions,
  type DrawShape,
  type DrawTool,
  type ShapeStyle,
} from "@n-uf/doodl";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";

/**
 * Content box of an element in CSS pixels (what the canvas buffer should
 * cover), or null when it has no size (hidden, detached, not laid out).
 */
function measureContentBox(
  el: HTMLElement,
): { width: number; height: number } | null {
  const cs = getComputedStyle(el);
  const px = (value: string): number => parseFloat(value) || 0;
  const width = el.clientWidth - px(cs.paddingLeft) - px(cs.paddingRight);
  const height = el.clientHeight - px(cs.paddingTop) - px(cs.paddingBottom);
  return width > 0 && height > 0 ? { width, height } : null;
}

export interface UseDoodlOptions
  extends Omit<DoodlOptions, "initialState" | "textLayer"> {
  /**
   * Canvas width in CSS pixels. With `height`, the buffer is sized to it at
   * mount and whenever it changes, and no auto-sizing runs. Alone, it fixes the
   * width while the height follows the measured box.
   */
  width?: number;
  /** Canvas height in CSS pixels (see `width`). */
  height?: number;
  /**
   * The element whose content box the canvas buffer follows when `width` or
   * `height` is not given (default: the canvas element itself). A
   * `ResizeObserver` keeps the buffer at that box times the device pixel ratio.
   * Calling `doodl.setDimensions(...)` yourself stops the auto-sizing.
   */
  sizeRef?: React.RefObject<HTMLElement | null>;
  /** Initial shapes */
  initialShapes?: DrawShape[];
  /** Callback when shapes change */
  onShapesChange?: (shapes: DrawShape[]) => void;
  /** Callback when selection changes */
  onSelectionChange?: (selectedIds: string[]) => void;
  /** Callback when tool changes */
  onToolChange?: (tool: DrawTool) => void;
  /** Callback when style changes */
  onStyleChange?: (style: ShapeStyle) => void;
  /** Callback when history state changes */
  onHistoryChange?: (state: { canUndo: boolean; canRedo: boolean }) => void;
}

export interface UseDoodlReturn {
  /** Doodl instance (null until the canvas is attached, live from the first commit on) */
  doodl: DoodlInstance | null;
  /**
   * Ref to the instance, set in a layout effect: readable from the parent's
   * first `useEffect` and from event handlers, never stale.
   */
  doodlRef: React.RefObject<DoodlInstance | null>;
  /** Ref to attach to canvas element */
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  /** Ref to attach to text layer element (for text-highlight) */
  textLayerRef: React.RefObject<HTMLElement | null>;
  /** Current shapes */
  shapes: DrawShape[];
  /** Current tool */
  tool: DrawTool;
  /** Current style */
  style: ShapeStyle;
  /** Selected shape IDs */
  selectedIds: string[];
  /** Can undo */
  canUndo: boolean;
  /** Can redo */
  canRedo: boolean;
  /** Set current tool */
  setTool: (tool: DrawTool) => void;
  /** Set current style */
  setStyle: (style: Partial<ShapeStyle>) => void;
  /** Set shapes */
  setShapes: (shapes: DrawShape[]) => void;
  /** Undo last action */
  undo: () => void;
  /** Redo last undone action */
  redo: () => void;
  /** Clear all shapes */
  clear: () => void;
  /** Delete selected shapes */
  deleteSelected: () => void;
  /** Export state as JSON string */
  exportJSON: () => string;
  /** Import state from JSON string */
  importJSON: (json: string) => void;
}

export function useDoodl(options: UseDoodlOptions = {}): UseDoodlReturn {
  const {
    width,
    height,
    sizeRef,
    initialShapes,
    initialTool = "select",
    initialStyle = DEFAULT_SHAPE_STYLE,
    backgroundColor,
    scale,
    readOnly,
    enablePing,
    defaultActivationAnimation,
    selectionOptions,
    clampInput,
    boundsPolicy,
    onShapesChange,
    onSelectionChange,
    onToolChange,
    onStyleChange,
    onHistoryChange,
  } = options;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLElement | null>(null);
  const doodlRef = useRef<DoodlInstance | null>(null);
  const initialShapesRef = useRef(initialShapes);
  // Latest sizing inputs, read by the observer and the sync effect below
  const sizeInputRef = useRef({ width, height, sizeRef });
  // Re-runs the sizing from the creation effect (set while an instance lives)
  const syncSizeRef = useRef<(() => void) | null>(null);

  // Refs to hold latest callbacks (avoids stale closure issues)
  const onShapesChangeRef = useRef(onShapesChange);
  const onSelectionChangeRef = useRef(onSelectionChange);
  const onToolChangeRef = useRef(onToolChange);
  const onStyleChangeRef = useRef(onStyleChange);
  const onHistoryChangeRef = useRef(onHistoryChange);

  // Keep callback refs updated
  useEffect(() => {
    onShapesChangeRef.current = onShapesChange;
  }, [onShapesChange]);

  useEffect(() => {
    onSelectionChangeRef.current = onSelectionChange;
  }, [onSelectionChange]);

  useEffect(() => {
    onToolChangeRef.current = onToolChange;
  }, [onToolChange]);

  useEffect(() => {
    onStyleChangeRef.current = onStyleChange;
  }, [onStyleChange]);

  useEffect(() => {
    onHistoryChangeRef.current = onHistoryChange;
  }, [onHistoryChange]);

  // State
  const [shapes, setShapesState] = useState<DrawShape[]>(initialShapes ?? []);
  const [tool, setToolState] = useState<DrawTool>(initialTool);
  const [style, setStyleState] = useState<ShapeStyle>(initialStyle);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [doodlState, setDoodlState] = useState<DoodlInstance | null>(null);

  // Create the Doodl instance when the canvas is available. A layout effect, so
  // the instance exists before the parent's first `useEffect` and before paint.
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // The instance rewrites the buffer and the CSS size. Keep what the canvas
    // had, so a re-run of this effect (StrictMode, Fast Refresh) starts from
    // it and does not read a DPR-scaled buffer back as the logical size.
    const original = {
      width: canvas.width,
      height: canvas.height,
      cssWidth: canvas.style.width,
      cssHeight: canvas.style.height,
    };

    const doodl = createDoodl(canvas, {
      initialTool,
      initialStyle,
      backgroundColor,
      scale,
      readOnly,
      enablePing,
      defaultActivationAnimation,
      textLayer: textLayerRef.current ?? undefined,
      selectionOptions,
      clampInput,
      boundsPolicy,
    });

    // Sizing. The buffer is sized before any shape is set: the bounds policy
    // enforces shapes against the canvas size, so loading them into the default
    // 300x150 buffer would clamp them (and an autosave would then keep that).
    // What the instance starts with is the baseline: a different size later on
    // means the consumer called `setDimensions` themselves, and they win.
    let applied = doodl.getDimensions();
    let consumerOwnsSize = false;
    let loading = false;
    let pendingShapes: DrawShape[] | null = initialShapesRef.current?.length
      ? initialShapesRef.current
      : null;

    /** Bring the buffer to the explicit props, else to the measured box. True once it has a size. */
    const syncSize = (): boolean => {
      const { width: w, height: h, sizeRef: target } = sizeInputRef.current;
      const current = doodl.getDimensions();
      if (current.width !== applied.width || current.height !== applied.height) {
        consumerOwnsSize = true;
      }
      const explicitW = w !== undefined && w > 0;
      const explicitH = h !== undefined && h > 0;
      const measured =
        (explicitW && explicitH) || consumerOwnsSize
          ? null
          : measureContentBox(target?.current ?? canvas);
      const nextW = explicitW
        ? w
        : consumerOwnsSize
          ? current.width
          : measured?.width;
      const nextH = explicitH
        ? h
        : consumerOwnsSize
          ? current.height
          : measured?.height;
      if (!nextW || !nextH) return false;
      if (nextW !== current.width || nextH !== current.height) {
        doodl.setDimensions(nextW, nextH);
      }
      applied = { width: nextW, height: nextH };
      return true;
    };

    const loadPendingShapes = (): void => {
      if (!pendingShapes) return;
      const shapesToLoad = pendingShapes;
      pendingShapes = null;
      loading = true;
      try {
        doodl.setShapes(shapesToLoad);
      } finally {
        loading = false;
      }
    };

    const sized = syncSize();
    const canObserve = typeof ResizeObserver !== "undefined";
    // No size yet (hidden, or no layout engine): with an observer the shapes
    // wait for the first real size, without one they load as they always did.
    if (sized || !canObserve) loadPendingShapes();

    // With both sides explicit the observer only compares numbers
    const resync = (): void => {
      if (syncSize()) loadPendingShapes();
    };
    syncSizeRef.current = resync;
    let observer: ResizeObserver | null = null;
    if (canObserve) {
      observer = new ResizeObserver(resync);
      observer.observe(sizeInputRef.current.sizeRef?.current ?? canvas);
    }

    // Event listeners (use refs to avoid stale closures)
    // Use flushSync for shapesChange to ensure immediate DOM updates
    // This fixes the "ghosting" issue where first shape wasn't visible
    doodl.on("shapesChange", (newShapes) => {
      // The initial load is not a change (it never was, before it could wait)
      if (loading) return;
      flushSync(() => {
        setShapesState(newShapes);
      });
      onShapesChangeRef.current?.(newShapes);
    });

    doodl.on("selectionChange", (ids) => {
      setSelectedIds(ids);
      onSelectionChangeRef.current?.(ids);
    });

    doodl.on("toolChange", (newTool) => {
      setToolState(newTool);
      onToolChangeRef.current?.(newTool);
    });

    doodl.on("styleChange", (newStyle) => {
      setStyleState(newStyle);
      onStyleChangeRef.current?.(newStyle);
    });

    doodl.on("historyChange", (state) => {
      setCanUndo(state.canUndo);
      setCanRedo(state.canRedo);
      onHistoryChangeRef.current?.(state);
    });

    doodlRef.current = doodl;
    setDoodlState(doodl);

    return () => {
      observer?.disconnect();
      syncSizeRef.current = null;
      doodl.destroy();
      canvas.width = original.width;
      canvas.height = original.height;
      canvas.style.width = original.cssWidth;
      canvas.style.height = original.cssHeight;
      doodlRef.current = null;
      setDoodlState(null);
    };
    // Only recreate on canvas change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the sizing inputs current and re-size when the explicit size changes
  useLayoutEffect(() => {
    sizeInputRef.current = { width, height, sizeRef };
    syncSizeRef.current?.();
  }, [width, height, sizeRef]);

  // Sync scale
  useEffect(() => {
    if (scale !== undefined) {
      doodlRef.current?.setScale(scale);
    }
  }, [scale]);

  // Sync readOnly
  useEffect(() => {
    if (readOnly !== undefined) {
      doodlRef.current?.setReadOnly(readOnly);
    }
  }, [readOnly]);

  // Sync enablePing
  useEffect(() => {
    if (enablePing !== undefined) {
      doodlRef.current?.setEnablePing(enablePing);
    }
  }, [enablePing]);

  // Sync defaultActivationAnimation
  useEffect(() => {
    if (defaultActivationAnimation !== undefined) {
      doodlRef.current?.setDefaultActivationAnimation(
        defaultActivationAnimation,
      );
    }
  }, [defaultActivationAnimation]);

  // Sync text layer
  useEffect(() => {
    const textLayer = textLayerRef.current;
    if (textLayer) {
      doodlRef.current?.setTextLayer(textLayer);
    }
  }, []);

  // Actions
  const setTool = useCallback((t: DrawTool) => {
    doodlRef.current?.setTool(t);
  }, []);

  const setStyle = useCallback((s: Partial<ShapeStyle>) => {
    doodlRef.current?.setStyle(s);
  }, []);

  const setShapes = useCallback((s: DrawShape[]) => {
    doodlRef.current?.setShapes(s);
  }, []);

  const undo = useCallback(() => {
    doodlRef.current?.undo();
  }, []);

  const redo = useCallback(() => {
    doodlRef.current?.redo();
  }, []);

  const clear = useCallback(() => {
    doodlRef.current?.setShapes([]);
  }, []);

  const deleteSelected = useCallback(() => {
    doodlRef.current?.deleteSelected();
  }, []);

  const exportJSON = useCallback(() => {
    return doodlRef.current?.exportJSON() ?? "{}";
  }, []);

  const importJSON = useCallback((json: string) => {
    doodlRef.current?.importJSON(json);
  }, []);

  return {
    doodl: doodlState,
    doodlRef,
    canvasRef,
    textLayerRef,
    shapes,
    tool,
    style,
    selectedIds,
    canUndo,
    canRedo,
    setTool,
    setStyle,
    setShapes,
    undo,
    redo,
    clear,
    deleteSelected,
    exportJSON,
    importJSON,
  };
}
