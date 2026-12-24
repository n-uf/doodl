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
  type TextStyle,
} from "@n-uf/doodl";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { initialTextStyle } from "./text-style";
import { syncedOf, useTextStyleSync } from "./use-text-style-sync";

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

/** A list of tools as one comparable string (`undefined` for no list). */
function adjustingToolsKey(
  tools: readonly string[] | undefined,
): string | undefined {
  return tools?.join(",");
}

/** What the core's `importJSON` reports: the file's version and the shapes left out. */
type ImportJSONResult = ReturnType<DoodlInstance["importJSON"]>;

export interface UseDoodlOptions
  extends Omit<DoodlOptions, "initialState" | "textLayer" | "initialTextStyle"> {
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
   * `height` is not given. Default: the canvas itself, so a bare `useDoodl`
   * keeps the canvas's own size (its CSS size, else its `width` / `height`
   * attributes). Pass an element to follow it instead, for example a CSS-sized
   * wrapper (the canvas must not decide that element's size, or it can grow
   * with it). A `ResizeObserver` keeps the buffer at that box times the device
   * pixel ratio, and a change of the device pixel ratio re-sizes it too.
   * Calling `doodl.setDimensions(...)` yourself stops the auto-sizing.
   */
  sizeRef?: React.RefObject<HTMLElement | null>;
  /**
   * Keyboard shortcuts of the core (default: true). `false` attaches no key
   * listener at all. It is read when the instance is created (at mount), not
   * synced afterwards.
   */
  keyboard?: boolean;
  /**
   * Touch and pen input (default: true), the core's `touch` option: `false`
   * leaves touch and pen alone (no pointer or touch listener, no `touch-action`
   * on the canvas), for a host with its own touch handling. It is read when the
   * instance is created (at mount), not synced afterwards: the core has no
   * setter, so a later change does nothing.
   */
  touch?: boolean;
  /**
   * Merge overlapping text highlight rects (default: true), the core's
   * `mergeHighlights` option. It is read when the instance is created (at
   * mount), not synced afterwards: the core has no setter, so a later change
   * does nothing.
   */
  mergeHighlights?: boolean;
  /**
   * The thinnest a stroke is drawn, in CSS pixels on screen (default 0: no
   * floor), the core's `minStrokePx` option. It is display only: stored stroke
   * widths and the saved state are untouched. It is applied at mount and a
   * later change is applied to the live instance (`setMinStrokePx`), so the
   * marks are redrawn at once; `undefined` or 0 removes the floor.
   */
  minStrokePx?: number;
  /**
   * The drawing tools that adjust the selection, the core's
   * `selectionAdjustingTools` option: with one of these active, a press on the
   * selection's handles or on a selected mark resizes or moves it instead of
   * drawing; with any other drawing tool a press always draws. `[]`: every
   * tool always draws. It is applied at mount, and a later change (compared by
   * the tools it lists, so an inline array does no harm) is applied to the live
   * instance (`setSelectionAdjustingTools`), from the next press on. Dropping
   * the prop keeps the list the instance has; the core's default applies again
   * at the next mount. No effect with `readOnly`.
   */
  selectionAdjustingTools?: DoodlOptions["selectionAdjustingTools"];
  /**
   * Your own cursors for the tools, the core's `cursors` option: CSS `cursor`
   * values by tool (`{ rect: "crosshair" }`; a tool left out keeps doodl's), or
   * `false` for the browser's own. It is read when the instance is created (at
   * mount), not synced afterwards.
   */
  cursors?: DoodlOptions["cursors"];
  /**
   * `false`: keep no undo history (a host with its own undo), the core's
   * `history` option. It is read when the instance is created (at mount), not
   * synced afterwards: the core has no setter, so a later change does nothing.
   */
  history?: DoodlOptions["history"];
  /**
   * Called at every primary press on the canvas, before the instance reads it,
   * the core's `onBeforePress` option (a host can switch the tool or select the
   * mark under the pointer so that very press acts on it). The core takes the
   * hook only at creation, so the hook is given a stable wrapper and the
   * latest function you pass is the one called: a new function on each render,
   * or one set after mount, works like the other callbacks.
   */
  onBeforePress?: DoodlOptions["onBeforePress"];
  /**
   * Rendering and performance configuration, the core's `performanceConfig`
   * option (pixel ratio cap, image smoothing, dirty rects, spatial index, and
   * so on). It is read when the instance is created (at mount). After that only
   * `rendering.maxDevicePixelRatio` is synced (through the core's
   * `setMaxDevicePixelRatio`, when that number changes; dropping it removes
   * the cap); every other field is not synced afterwards. An inline object
   * literal does no harm: only the number is compared.
   */
  performanceConfig?: DoodlOptions["performanceConfig"];
  /** Initial shapes */
  initialShapes?: DrawShape[];
  /**
   * The text style for new text (font family, size, weight, style, alignment,
   * colour, opacity). It is applied with the instance's `setTextStyle` at mount,
   * and after that only the fields that changed are sent, so a value set through
   * `setTextStyle` (the ref's or the hook's) survives a change of another field.
   * Only new text takes it: placed text keeps what it has (change it with
   * `updateShape`). A field left out keeps its current value, `color` included;
   * to make new text follow the drawing fill again, pass the key with an
   * undefined value (`{ color: undefined }`). The library loads no fonts.
   */
  textStyle?: Partial<TextStyle>;
  /** Callback when shapes change */
  onShapesChange?: (shapes: DrawShape[]) => void;
  /** Callback when selection changes */
  onSelectionChange?: (selectedIds: string[]) => void;
  /** Callback when tool changes */
  onToolChange?: (tool: DrawTool) => void;
  /** Callback when style changes */
  onStyleChange?: (style: ShapeStyle) => void;
  /** Callback when the text style for new text changes */
  onTextStyleChange?: (style: TextStyle) => void;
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
  /** The text style for new text (the instance's, kept in step by its `textStyleChange`) */
  textStyle: TextStyle;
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
  /** Change the text style for new text; placed text is untouched */
  setTextStyle: (style: Partial<TextStyle>) => void;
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
  /**
   * Import state from a JSON string, read as the core's `importJSON` does.
   * Returns the file's `version` and how many invalid shapes were `dropped`
   * (`undefined` before the instance exists); throws what the core throws for a
   * file it refuses, and then changes nothing.
   */
  importJSON: (json: string) => ImportJSONResult | undefined;
}

export function useDoodl(options: UseDoodlOptions = {}): UseDoodlReturn {
  const {
    width,
    height,
    sizeRef,
    initialShapes,
    initialTool = "select",
    initialStyle = DEFAULT_SHAPE_STYLE,
    textStyle: textStyleProp,
    backgroundColor,
    scale,
    readOnly,
    keyboard,
    touch,
    mergeHighlights,
    minStrokePx,
    selectionAdjustingTools,
    cursors,
    history,
    onBeforePress,
    performanceConfig,
    enablePing,
    defaultActivationAnimation,
    selectionOptions,
    clampInput,
    boundsPolicy,
    onShapesChange,
    onSelectionChange,
    onToolChange,
    onStyleChange,
    onTextStyleChange,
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
  // Initial shapes not loaded yet (the buffer has no real size); wholesale
  // replacements by `setShapes`, `clear` and `importJSON` supersede them
  const pendingShapesRef = useRef<DrawShape[] | null>(null);

  // Refs to hold latest callbacks (avoids stale closure issues)
  const onShapesChangeRef = useRef(onShapesChange);
  const onSelectionChangeRef = useRef(onSelectionChange);
  const onToolChangeRef = useRef(onToolChange);
  const onStyleChangeRef = useRef(onStyleChange);
  const onTextStyleChangeRef = useRef(onTextStyleChange);
  const onHistoryChangeRef = useRef(onHistoryChange);
  const onBeforePressRef = useRef(onBeforePress);
  // The `minStrokePx` the instance has (set at creation and on each sync)
  const appliedMinStrokePxRef = useRef(minStrokePx);
  // The adjusting tools the instance has, as a key (set at creation and on each sync)
  const appliedAdjustingToolsRef = useRef(adjustingToolsKey(selectionAdjustingTools));
  // Same for the pixel ratio cap in `performanceConfig.rendering`
  const appliedMaxDprRef = useRef(
    performanceConfig?.rendering?.maxDevicePixelRatio,
  );
  // The text style the instance starts with (the prop at mount)
  const initialTextStyleRef = useRef(textStyleProp);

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
    onTextStyleChangeRef.current = onTextStyleChange;
  }, [onTextStyleChange]);

  useEffect(() => {
    onHistoryChangeRef.current = onHistoryChange;
  }, [onHistoryChange]);

  useEffect(() => {
    onBeforePressRef.current = onBeforePress;
  }, [onBeforePress]);

  // State
  const [shapes, setShapesState] = useState<DrawShape[]>(initialShapes ?? []);
  const [tool, setToolState] = useState<DrawTool>(initialTool);
  const [style, setStyleState] = useState<ShapeStyle>(initialStyle);
  // The prop's valid fields over the defaults, so `textStyle` is right on the
  // first render, before the instance exists (it then follows the instance)
  const [textStyle, setTextStyleState] = useState<TextStyle>(() =>
    initialTextStyle(textStyleProp)
  );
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

    // The box the buffer follows: the `sizeRef` element when one is passed,
    // else the canvas itself (its own CSS size, or its width/height attributes).
    const sizeTarget = (): HTMLElement =>
      sizeInputRef.current.sizeRef?.current ?? canvas;

    const doodl = createDoodl(canvas, {
      initialTool,
      initialStyle,
      initialTextStyle: initialTextStyleRef.current,
      backgroundColor,
      scale,
      readOnly,
      keyboard,
      touch,
      mergeHighlights,
      minStrokePx,
      selectionAdjustingTools,
      cursors,
      history,
      // The core takes the hook once: a wrapper that calls the latest function
      // (so a hook set after mount, or a new one each render, works)
      onBeforePress: (event, point) => onBeforePressRef.current?.(event, point),
      performanceConfig,
      enablePing,
      defaultActivationAnimation,
      textLayer: textLayerRef.current ?? undefined,
      selectionOptions,
      clampInput,
      boundsPolicy,
    });
    // What `minStrokePx` and the adjusting tools the instance was created with
    // (the sync effects below send only a change)
    appliedMinStrokePxRef.current = minStrokePx;
    appliedAdjustingToolsRef.current = adjustingToolsKey(selectionAdjustingTools);
    appliedMaxDprRef.current = performanceConfig?.rendering?.maxDevicePixelRatio;

    // Sizing. The buffer is sized before any shape is set: the bounds policy
    // enforces shapes against the canvas size, so loading them into the default
    // 300x150 buffer would clamp them (and an autosave would then keep that).
    // What the instance starts with is the baseline: a different size later on
    // means the consumer called `setDimensions` themselves, and they win.
    let applied = doodl.getDimensions();
    let consumerOwnsSize = false;
    let loading = false;
    // The initial shapes wait here until the buffer has a real size. A change
    // that arrives meanwhile (an `addShape`) is merged in when they load.
    let changedWhilePending = false;
    pendingShapesRef.current = initialShapesRef.current?.length
      ? initialShapesRef.current
      : null;

    /** Bring the buffer to the explicit props, else to the measured box. True once it has a size. */
    const syncSize = (): boolean => {
      const { width: w, height: h } = sizeInputRef.current;
      const current = doodl.getDimensions();
      if (current.width !== applied.width || current.height !== applied.height) {
        consumerOwnsSize = true;
      }
      const explicitW = w !== undefined && w > 0;
      const explicitH = h !== undefined && h > 0;
      const measured =
        (explicitW && explicitH) || consumerOwnsSize
          ? null
          : measureContentBox(sizeTarget());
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
      const pending = pendingShapesRef.current;
      if (!pending) return;
      pendingShapesRef.current = null;
      // Shapes added while the box had no size come after the initial ones. One
      // that is already on the instance under the same id (an `importJSON` of
      // the same drawing) is not loaded twice.
      let merged = pending;
      if (changedWhilePending) {
        const current = doodl.getShapes();
        const present = new Set(current.map((s) => s.id));
        merged = [...pending.filter((s) => !present.has(s.id)), ...current];
      }
      loading = true;
      try {
        doodl.setShapes(merged);
      } finally {
        loading = false;
      }
      if (changedWhilePending) {
        // One change for the merge (no flushSync: this can run inside a commit)
        const now = doodl.getShapes();
        setShapesState(now);
        onShapesChangeRef.current?.(now);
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
      observer.observe(sizeTarget());
    }

    // A changed device pixel ratio (the window moves to another screen, the page
    // zooms) does not resize the box, so nothing above would notice. The buffer
    // is DPR x CSS size: set the same CSS size again and the instance re-reads
    // the ratio. A `(resolution: Ndppx)` query fires once when the ratio leaves N.
    let dprQuery: MediaQueryList | null = null;
    const onDprChange = (): void => {
      watchDpr();
      const size = doodl.getDimensions();
      doodl.setDimensions(size.width, size.height);
    };
    const watchDpr = (): void => {
      dprQuery?.removeEventListener("change", onDprChange);
      dprQuery = null;
      if (typeof window.matchMedia !== "function") return;
      dprQuery = window.matchMedia(
        `(resolution: ${window.devicePixelRatio}dppx)`,
      );
      dprQuery.addEventListener("change", onDprChange);
    };
    watchDpr();

    // Event listeners (use refs to avoid stale closures)
    // Use flushSync for shapesChange to ensure immediate DOM updates
    // This fixes the "ghosting" issue where first shape wasn't visible
    doodl.on("shapesChange", (newShapes) => {
      // The initial load is not a change (it never was, before it could wait)
      if (loading) return;
      if (pendingShapesRef.current) changedWhilePending = true;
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

    doodl.on("textStyleChange", (next) => {
      setTextStyleState(next);
      onTextStyleChangeRef.current?.(next);
    });

    doodl.on("historyChange", (state) => {
      setCanUndo(state.canUndo);
      setCanRedo(state.canRedo);
      onHistoryChangeRef.current?.(state);
    });

    // The instance starts with the prop's text style: take it as the state,
    // and as what the prop has been synced to
    setTextStyleState(doodl.getTextStyle());
    syncedTextStyleRef.current = syncedOf(initialTextStyleRef.current);

    doodlRef.current = doodl;
    setDoodlState(doodl);

    return () => {
      observer?.disconnect();
      dprQuery?.removeEventListener("change", onDprChange);
      syncSizeRef.current = null;
      pendingShapesRef.current = null;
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

  // Sync performanceConfig.rendering.maxDevicePixelRatio, the one part of the
  // config the core can change (`setMaxDevicePixelRatio`). Keyed by the number,
  // so a new config object with the same cap does nothing. A layout effect placed
  // before the size sync below: a resize that comes with a new cap is applied at
  // the new cap (a canvas buffer over a device's limit is refused, and blank).
  const maxDevicePixelRatio = performanceConfig?.rendering?.maxDevicePixelRatio;
  useLayoutEffect(() => {
    if (Object.is(appliedMaxDprRef.current, maxDevicePixelRatio)) return;
    appliedMaxDprRef.current = maxDevicePixelRatio;
    doodlRef.current?.setMaxDevicePixelRatio(maxDevicePixelRatio);
  }, [maxDevicePixelRatio]);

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

  // Sync minStrokePx. The core takes `undefined` as "no floor", so going back to
  // undefined clears it. Only a change is sent (the instance already has the
  // value it was created with, and the setter re-indexes every shape).
  useEffect(() => {
    // `Object.is`, so a NaN that is already applied is not sent again
    if (Object.is(appliedMinStrokePxRef.current, minStrokePx)) return;
    appliedMinStrokePxRef.current = minStrokePx;
    doodlRef.current?.setMinStrokePx(minStrokePx);
  }, [minStrokePx]);

  // Sync selectionAdjustingTools. Keyed by the tools it lists, so an inline
  // array does nothing; only a change is sent (the instance already has what it
  // was created with). A prop that is left out changes nothing: the core has
  // no way back to its default list.
  const adjustingToolsSyncKey = adjustingToolsKey(selectionAdjustingTools);
  useEffect(() => {
    if (!selectionAdjustingTools) return;
    if (appliedAdjustingToolsRef.current === adjustingToolsSyncKey) return;
    appliedAdjustingToolsRef.current = adjustingToolsSyncKey;
    doodlRef.current?.setSelectionAdjustingTools(selectionAdjustingTools);
    // The list is read through the key: a new array with the same tools does nothing
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adjustingToolsSyncKey]);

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

  // Sync the text style for new text with the `textStyle` prop, field by field
  // (a value the host set stays: see `useTextStyleSync`). Here, after the
  // callback refs are updated, so a render that changes the style and
  // `onTextStyleChange` together reports to the new callback. The ref holds what
  // the prop was last synced to (the instance creation sets it).
  const syncedTextStyleRef = useTextStyleSync(textStyleProp, doodlRef);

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

  const setTextStyle = useCallback((s: Partial<TextStyle>) => {
    doodlRef.current?.setTextStyle(s);
  }, []);

  const setShapes = useCallback((s: DrawShape[]) => {
    pendingShapesRef.current = null; // replaces everything, initial shapes included
    doodlRef.current?.setShapes(s);
  }, []);

  const undo = useCallback(() => {
    doodlRef.current?.undo();
  }, []);

  const redo = useCallback(() => {
    doodlRef.current?.redo();
  }, []);

  const clear = useCallback(() => {
    pendingShapesRef.current = null;
    doodlRef.current?.setShapes([]);
  }, []);

  const deleteSelected = useCallback(() => {
    doodlRef.current?.deleteSelected();
  }, []);

  const exportJSON = useCallback(() => {
    return doodlRef.current?.exportJSON() ?? "{}";
  }, []);

  const importJSON = useCallback((json: string): ImportJSONResult | undefined => {
    // A file that is refused (a StateError) leaves the pending initial shapes
    // alone: they are cleared only once the core has loaded the file.
    const result = doodlRef.current?.importJSON(json);
    if (result) pendingShapesRef.current = null;
    return result;
  }, []);

  return {
    doodl: doodlState,
    doodlRef,
    canvasRef,
    textLayerRef,
    shapes,
    tool,
    style,
    textStyle,
    selectedIds,
    canUndo,
    canRedo,
    setTool,
    setStyle,
    setTextStyle,
    setShapes,
    undo,
    redo,
    clear,
    deleteSelected,
    exportJSON,
    importJSON,
  };
}
