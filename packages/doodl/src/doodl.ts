/**
 * Doodl - Vanilla canvas drawing and annotation library
 *
 * A framework-agnostic drawing runtime that manages:
 * - Shape state (add, update, remove, selection)
 * - Drawing tools (rect, ellipse, polygon, freehand)
 * - Mouse/keyboard event handling (via MouseDriver)
 * - Canvas rendering with RAF
 *
 * Can be used with any framework or vanilla JS.
 */

import type { KeyboardCommand, PingEffect, SelectionDriverOptions } from "./drivers";
import {
  HistoryDriver,
  KeyboardDriver,
  MouseDriver,
  readState,
  readStateJSON,
  RenderDriver,
  SelectionDriver,
  SpatialIndex,
} from "./drivers";
import {
  defaultColorForAnimation,
  defaultDurationForAnimation,
} from "./effects/activation-animation";
import type { ActivationAnimationType } from "./effects/activation-animation";

export type {
  ActivationAnimationFrame,
  ActivationAnimationRenderer,
  ActivationAnimationType,
  BuiltinActivationAnimation,
} from "./effects/activation-animation";
export {
  defaultColorForAnimation,
  defaultDurationForAnimation,
  getActivationAnimationRenderer,
  registerActivationAnimation,
} from "./effects/activation-animation";
import {
  createHighlightController,
  createSelectController,
  createTextController,
  createTextHighlightController,
  DEFAULT_TEXT_TOOL_STYLE,
  EllipseController,
  enforceShapeBounds,
  SelectController,
  extractShapeText,
  filterPersistedShapes,
  filterSelectableShapes,
  filterTrackedShapes,
  findTopmostShapeAtPoint,
  FreehandController,
  getShapeBounds,
  isPointInShape,
  mergeTextStyle,
  PolygonController,
  RectController,
  shapeWantsCapturedText,
  type TextStyle,
} from "./shapes";
import type {
  ControllerAction,
  ControllerContext,
  DrawingController,
} from "./shapes/common/controllers";
import { drawnStrokeWidth } from "./shapes/common/dispatch";
import { extractWordsFromBounds } from "./shapes/common/utils/text-intersection";
import type { TextHighlightShape } from "./shapes/text-highlight";
import {
  createTextHighlightShape,
  DEFAULT_TEXT_HIGHLIGHT_STYLE,
  mergeWithExistingHighlights,
  subtractFromExistingHighlights,
} from "./shapes/text-highlight";
import type {
  Bounds,
  DoodlPerformanceConfig,
  DrawingState,
  DrawModifiers,
  DrawShape,
  DrawTool,
  Point,
  ShapeStyle,
  ShapeUpdate,
} from "./types";
import {
  createPerformanceConfig,
  DEFAULT_SHAPE_STYLE,
  DRAWING_STATE_FORMAT,
  DRAWING_STATE_VERSION,
  generateShapeId,
  SHAPE_VERSION,
  TOOL_CONFIGS,
} from "./types";
import type { BoundsPolicy } from "./types/bounds-policy";
import { isPersisted, isTracked } from "./types/behavior";
import { touchActionFor } from "./drivers/touch-input";
import {
  createView,
  hitToleranceUnits,
  toMinStrokePx,
  type View,
} from "./view";

/** Say so when loading a saved state left shapes out (`importJSON` reports it instead). */
function warnDroppedShapes(dropped: number): void {
  if (dropped > 0) {
    console.warn(
      `[Doodl] ${dropped} invalid shape${dropped === 1 ? "" : "s"} dropped while loading the state`
    );
  }
}

export interface DoodlOptions {
  /**
   * Initial drawing state. Read like `importJSON` (converted from an earlier
   * version, invalid shapes dropped, a newer version throws `StateError`);
   * shapes keep their stored geometry whatever the canvas size.
   */
  initialState?: DrawingState;
  /** Initial tool */
  initialTool?: DrawTool;
  /** Initial style */
  initialStyle?: ShapeStyle;
  /**
   * Initial text style for new text (font family, size, weight, style,
   * alignment, colour, opacity). Fields you leave out keep their defaults
   * (`DEFAULT_TEXT_TOOL_STYLE`). Placed text is not affected by later changes.
   */
  initialTextStyle?: Partial<TextStyle>;
  /** Background color */
  backgroundColor?: string;
  /** Scale factor for rendering */
  scale?: number;
  /**
   * The thinnest a stroke is drawn, in CSS pixels on screen (default 0: no
   * floor). A stroke that would draw thinner than this, at a small `scale`
   * for instance, draws this wide; hit tests use the same width. It is a
   * display floor only: stored `strokeWidth` values and the saved state are
   * not touched, and a `screenSpaceStroke` stroke keeps its own width. A host that shows a picture much smaller than its natural
   * size sets 1 so thin marks stay visible.
   */
  minStrokePx?: number;
  /**
   * Selection-only mode (default: false).
   * Disables drawing, drag, resize, delete, and history mutations.
   * Pointer selection and programmatic `select()` still work.
   */
  readOnly?: boolean;
  /**
   * Keyboard shortcuts (default: true): Ctrl/Cmd+Z, Ctrl+Shift+Z / Ctrl+Y,
   * Delete, Backspace and Escape. `false` attaches no key listener at all, so
   * the instance never sees a key and never cancels one. With the default, keys
   * aimed at the host page's own focused elements (text fields, links, buttons,
   * a site dialog) are left alone; the instance acts only on keys aimed at the
   * canvas, the page (body) or the canvas's container.
   */
  keyboard?: boolean;
  /**
   * Touch and pen input (default: true): a finger or a pen draws, selects and
   * drags like the mouse, and the instance sets `touch-action` on the canvas
   * by the tool. `false` leaves touch and pen alone: the instance listens to no
   * pointer or touch event, never sets `touch-action` (the page scrolls under
   * a finger), and a touch reaches it only as the mouse events the browser
   * sends after a tap. For a host with its own touch handling.
   */
  touch?: boolean;
  /**
   * Called at every primary press on the canvas (the mouse's left button, and
   * a finger or pen with `touch` on), before the instance reads the press.
   * What the hook changes (`setTool`, `select`, `setShapes`) is what this very
   * press sees: a host can switch to a drawing tool so the press draws, or
   * select the mark under the pointer so the press drags it. `point` is in
   * shape coordinates, as the press is read. A touch the page may scroll
   * (Select over empty space) reaches the hook only at its tap; if the hook
   * changes the tool, who owns the touch is asked again. What the hook throws
   * is reported (`reportError`) and drops that press; destroying the instance
   * in the hook ends it. `event.preventDefault()` does not stop the press. It
   * keeps the focus where it is only where nothing moved it first: under a
   * root binding (page views with `bindDocumentInput`, `scope: "root"`) the
   * binder has already moved the focus to the root, in the capture phase, so
   * the hook cannot keep it; a host that needs it kept marks that part with
   * `outside` or presses on an interactive element. With this hook a host
   * never depends on the order of its own listeners and the instance's.
   */
  onBeforePress?: (event: MouseEvent, point: Point) => void;
  /**
   * Allow activation-frame `ping()` animation (default: true).
   * When false, `ping()` is a no-op (locate/select still work).
   */
  enablePing?: boolean;
  /**
   * Default activation animation when `ping()` omits `type` (default: `"ping"`).
   * Built-ins: `"ping"` | `"locateFlash"` | `"pulse"`. Custom names via
   * `registerActivationAnimation()`.
   */
  defaultActivationAnimation?: ActivationAnimationType;
  /** Text layer element for text-highlight tool (optional) */
  textLayer?: HTMLElement;
  /** Selection driver options (touch and pen follow the `touch` option) */
  selectionOptions?: Omit<SelectionDriverOptions, "scale" | "touch">;
  /** Merge overlapping text highlight rects (default: true) */
  mergeHighlights?: boolean;
  /** Clamp mouse input to canvas bounds during drawing (default: true) */
  clampInput?: boolean;
  /**
   * Policy for shapes that exceed canvas bounds (default: "constrain")
   * - "constrain": Translate shape to fit within bounds
   * - "reject": Don't add shape, log warning
   * - "allow": Allow shape outside bounds
   */
  boundsPolicy?: BoundsPolicy;
  /**
   * Performance configuration including rendering quality options
   * Controls DPR handling, image smoothing, pixel snapping, and GPU optimization
   */
  performanceConfig?: DoodlPerformanceConfig;
}

export interface DoodlEvents {
  /** Fired when shapes change */
  shapesChange: (shapes: DrawShape[]) => void;
  /** Fired when selection changes */
  selectionChange: (selectedIds: string[]) => void;
  /** Fired when tool changes */
  toolChange: (tool: DrawTool) => void;
  /** Fired when style changes */
  styleChange: (style: ShapeStyle) => void;
  /** Fired when the text style for new text changes (`setTextStyle`) */
  textStyleChange: (style: TextStyle) => void;
  /** Fired on any state change */
  stateChange: (state: DrawingState) => void;
  /** Fired when history changes (undo/redo availability) */
  historyChange: (state: { canUndo: boolean; canRedo: boolean }) => void;
}

export interface PingOptions {
  /**
   * Animation preset (default: doodl `defaultActivationAnimation`, else `"ping"`).
   * - `"ping"`: border-trace comet (historical default)
   * - `"locateFlash"`: expanding box-shadow flash (console pre-doodl locate)
   * - `"pulse"`: soft expanding outline
   * Custom ids work after `registerActivationAnimation(name, renderer)`.
   */
  type?: ActivationAnimationType;
  /** Duration in milliseconds (default depends on `type`) */
  duration?: number;
  /** RGB color tuple (default depends on `type`) */
  color?: [number, number, number];
}

type EventName = keyof DoodlEvents;
type EventCallback<T extends EventName> = DoodlEvents[T];

// =============================================================================
// DOODL
// =============================================================================

export class Doodl {
  // Canvas
  private _canvas: HTMLCanvasElement;

  // State
  private _shapes: DrawShape[] = [];
  private _selectedIds: Set<string> = new Set();
  private _previewShape: DrawShape | null = null;
  private _hoveredShapeId: string | null = null;

  // Tool state
  private _tool: DrawTool = "select";
  private _style: ShapeStyle = { ...DEFAULT_SHAPE_STYLE };
  private _textStyle: TextStyle = { ...DEFAULT_TEXT_TOOL_STYLE };

  // Drawing controllers (runtime instances)
  private _controllers: Record<DrawTool, DrawingController<DrawShape>>;

  // Drivers
  private _mouseDriver: MouseDriver;
  /** Null with the `keyboard: false` option: no key listener at all */
  private _keyboardDriver: KeyboardDriver | null;
  private _renderDriver: RenderDriver;
  private _historyDriver: HistoryDriver<DrawShape[]>;
  private _selectionDriver: SelectionDriver | null = null;
  /** A pointer drag is in progress: its changes become one undo step at the end */
  private _dragging = false;
  /** The tracked shapes before the drag changed any; null until it does */
  private _dragBase: DrawShape[] | null = null;
  /** Each shape the drag touched, as it was before (to put back on cancel) */
  private _dragOrig = new Map<string, DrawShape>();
  private _modifiers: DrawModifiers = { shift: false, ctrl: false, alt: false };

  // Performance optimization
  private _spatialIndex: SpatialIndex<DrawShape>;

  // Text layer reference (for text extraction on shape creation/update)
  private _textLayer: HTMLElement | null = null;

  // Options
  private _readOnly: boolean;
  /** Touch and pen input is on (the `touch` option) */
  private _touch: boolean;
  private _enablePing: boolean;
  private _defaultActivationAnimation: ActivationAnimationType;
  /** Scale, size, DPR cap, `minStrokePx` and hit tolerance (shared with the drivers) */
  private _view: View;
  private _selectionOptions: Omit<SelectionDriverOptions, "scale" | "touch">;
  private _mergeHighlights: boolean;
  private _boundsPolicy: BoundsPolicy;

  // Ephemeral visual effects
  private _pingEffects: Map<string, PingEffect> = new Map();

  // Events
  private _listeners: Map<EventName, Set<EventCallback<EventName>>> = new Map();

  constructor(canvas: HTMLCanvasElement, options: DoodlOptions = {}) {
    this._canvas = canvas;

    // Apply options
    // Opening a saved state validates and migrates it but never applies the
    // bounds policy. The option stays lenient, as it always was: a missing or
    // unusable `shapes` is an empty canvas. Only a state from a newer doodl
    // throws StateError.
    if (options.initialState) {
      const { state, dropped } = readState(options.initialState, {
        lenient: true,
      });
      this._shapes = state.shapes;
      warnDroppedShapes(dropped);
    } else {
      this._shapes = [];
    }
    this._tool = options.initialTool ?? "select";
    this._style = options.initialStyle ?? { ...DEFAULT_SHAPE_STYLE };
    this._textStyle = mergeTextStyle(
      DEFAULT_TEXT_TOOL_STYLE,
      options.initialTextStyle
    );
    this._readOnly = options.readOnly ?? false;
    this._touch = options.touch !== false;
    this._enablePing = options.enablePing ?? true;
    this._defaultActivationAnimation =
      options.defaultActivationAnimation ?? "ping";
    this._selectionOptions = options.selectionOptions ?? {};
    this._mergeHighlights = options.mergeHighlights ?? true;
    this._boundsPolicy = options.boundsPolicy ?? "constrain";

    // readOnly is selection-only — keep pointer/keyboard attached for select.
    if (this._readOnly && this._tool !== "select") {
      this._tool = "select";
    }
    // A tool chosen at creation gets its cursor too (a tool change sets it; Select is left to the host's own).
    if (this._tool !== "select") this._updateCursor();

    // Create drawing controllers
    this._controllers = {
      select: createSelectController(),
      rect: new RectController(),
      ellipse: new EllipseController(),
      polygon: new PolygonController(),
      freehand: new FreehandController(),
      highlight: createHighlightController(),
      text: createTextController({ getTextStyle: () => this._textStyle }),
      "text-highlight": createTextHighlightController(),
      "text-unhighlight": createTextHighlightController(), // Same controller, different handling
    };

    // Resolve performance config with defaults
    const perfConfig = createPerformanceConfig(options.performanceConfig);

    // The one view the render and mouse drivers read; the render driver
    // records the logical size in it
    this._view = createView({
      scale: options.scale,
      minStrokePx: toMinStrokePx(options.minStrokePx),
      maxDevicePixelRatio: perfConfig.rendering.maxDevicePixelRatio,
    });

    // Create render driver with rendering quality config
    this._renderDriver = new RenderDriver(
      canvas,
      {
        getShapes: () => this._shapes,
        getSelectedIds: () => this._selectedIds,
        getPreviewShape: () => this._previewShape,
        getEditState: () => this._getEditState(),
        getPingEffects: () => this._getActivePingEffects(),
        isReadOnly: () => this._readOnly,
      },
      {
        backgroundColor: options.backgroundColor ?? "transparent",
        view: this._view,
        useDirtyRects: perfConfig.useDirtyRects,
        rendering: perfConfig.rendering,
      }
    );

    // Create mouse driver (always enabled — readOnly gates mutations, not select)
    this._mouseDriver = new MouseDriver(
      canvas,
      {
        onPress: options.onBeforePress,
        onStart: this._handleMouseStart.bind(this),
        onMove: this._handleMouseMove.bind(this),
        onEnd: this._handleMouseEnd.bind(this),
        onDblClick: this._handleDblClick.bind(this),
        onHover: this._handleMouseHover.bind(this),
        // The browser took a touch or pen gesture (or the system did)
        onCancel: this._cancelCurrentOperation.bind(this),
      },
      {
        // The size the render driver recorded in the view, not canvas.width /
        // dpr: the buffer is Math.round(logical * dpr), inexact at fractional
        // ratios.
        view: this._view,
        disabled: false,
        clamp: options.clampInput ?? true,
        ownsTouch: this._touch ? this._ownsTouch.bind(this) : undefined,
      }
    );
    this._updateTouchAction();

    // Create keyboard driver (Escape still useful in readOnly; mutations gated)
    // (`keyboard: false` attaches nothing.) It acts only on keys aimed at the
    // canvas, the page itself or the canvas's container, never on the host
    // page's own focused elements.
    this._keyboardDriver =
      options.keyboard === false
        ? null
        : new KeyboardDriver(
            {
              onCommand: this._handleKeyboardCommand.bind(this),
              onModifiersChange: (modifiers) => {
                this._modifiers = modifiers;
              },
            },
            {
              disabled: false,
              surface: canvas,
              // Escape cancels a gesture under way wherever focus is (a
              // toolbar button the user just clicked keeps it)
              isBusy: () => this._gestureInProgress(),
            }
          );

    // Create history driver
    this._historyDriver = new HistoryDriver<DrawShape[]>();
    this._historyDriver.setOnChange((state) => {
      this._emit("historyChange", {
        canUndo: state.canUndo,
        canRedo: state.canRedo,
      });
    });

    // Create spatial index for O(log n) hit testing
    // A stroke reaches half its drawn width past the geometry, so the indexed
    // bounds grow by that. The drawn width depends on the scale (screen-space
    // strokes, the `minStrokePx` floor), so `setScale` rebuilds the index.
    this._spatialIndex = new SpatialIndex<DrawShape>(
      (shape) => {
        const bounds = getShapeBounds(
          shape,
          this._renderDriver.getMeasureContext()
        );
        const stroked =
          shape.style.stroke !== undefined && shape.style.stroke !== "none";
        if (!stroked) return bounds;
        const half = drawnStrokeWidth(shape, this._view) / 2;
        if (!(half > 0)) return bounds;
        return {
          x: bounds.x - half,
          y: bounds.y - half,
          width: bounds.width + half * 2,
          height: bounds.height + half * 2,
        };
      },
      { cellSize: 100 }
    );
    // Initialize with any initial shapes
    if (this._shapes.length > 0) {
      this._spatialIndex.rebuild(this._shapes);
    }

    // Store text layer and create selection driver if provided
    if (options.textLayer) {
      this._textLayer = options.textLayer;
      this._createSelectionDriver(options.textLayer);
    }
  }

  // ===========================================================================
  // SELECTION DRIVER (for text-highlight tool)
  // ===========================================================================

  private _createSelectionDriver(textLayer: HTMLElement): void {
    this._selectionDriver = new SelectionDriver(
      this._canvas,
      textLayer,
      {
        onSelectionStart: () => {
          // Could emit event or update preview
        },
        // eslint-disable-next-line @typescript-eslint/no-unused-vars -- Parameter prefixed with _ is intentionally unused
        onSelectionChange: (rects, _text) => {
          // Update preview during selection
          if (rects.length > 0) {
            const isEraser = this._tool === "text-unhighlight";
            this._previewShape = {
              id: "preview-text-highlight",
              type: "text-highlight",
              rects,
              text: "",
              style: {
                ...DEFAULT_TEXT_HIGHLIGHT_STYLE,
                fill: isEraser
                  ? "#ff6b6b"
                  : (DEFAULT_TEXT_HIGHLIGHT_STYLE.fill ?? "#FFEB3B"),
                fillOpacity:
                  (DEFAULT_TEXT_HIGHLIGHT_STYLE.fillOpacity ?? 0.4) * 0.7,
              },
            } as DrawShape;
            this._requestRender();
          }
        },
        onSelectionEnd: (rects, text) => {
          if (rects.length === 0) {
            this._previewShape = null;
            this._requestRender();
            return;
          }

          if (this._tool === "text-unhighlight") {
            // Eraser mode: subtract from existing highlights
            this._applyTextUnhighlight(rects);
          } else {
            // Highlight mode: add new highlight
            const shape = createTextHighlightShape(
              rects,
              text,
              DEFAULT_TEXT_HIGHLIGHT_STYLE
            );
            this._addShape(shape);
          }

          this._previewShape = null;
          this._requestRender();
        },
        onSelectionCancel: () => {
          this._previewShape = null;
          this._requestRender();
        },
      },
      {
        scale: this._view.scale,
        mergeHighlights: this._mergeHighlights,
        ...this._selectionOptions,
        touch: this._touch,
      }
    );
  }

  /**
   * Apply text unhighlight (eraser) operation
   */
  private _applyTextUnhighlight(eraserRects: Bounds[]): void {
    const existingHighlights = this._shapes.filter(
      (s): s is TextHighlightShape => s.type === "text-highlight"
    );

    if (existingHighlights.length === 0) {
      return; // Nothing to erase
    }

    // Each piece left reads the whole words its rects still cover.
    const layer = this._textLayer;
    const result = subtractFromExistingHighlights(
      eraserRects,
      existingHighlights,
      {
        textOf: layer
          ? (rects) =>
              extractWordsFromBounds(
                layer,
                rects,
                this._view.scale,
                undefined,
                true
              )
          : undefined,
      }
    );

    // Check if any changes were made
    if (
      result.removedIds.length === 0 &&
      result.modifiedShapes.length === 0 &&
      result.splitShapes.length === 0
    ) {
      return; // No changes
    }

    // Push undo state
    this._pushUndo();

    // Remove fully erased shapes
    if (result.removedIds.length > 0) {
      this._shapes = this._shapes.filter(
        (s) => !result.removedIds.includes(s.id)
      );
    }

    // Update modified shapes
    if (result.modifiedShapes.length > 0) {
      const modifiedMap = new Map(result.modifiedShapes.map((s) => [s.id, s]));
      this._shapes = this._shapes.map(
        (s) => (modifiedMap.get(s.id) as DrawShape) ?? s
      );
    }

    // Add split shapes
    if (result.splitShapes.length > 0) {
      this._shapes = [...this._shapes, ...result.splitShapes];
    }

    this._emit("shapesChange", this._shapes);
    this._emitStateChange();
  }

  // ===========================================================================
  // LIFECYCLE
  // ===========================================================================

  /**
   * Destroy and cleanup resources
   */
  destroy(): void {
    this._mouseDriver.destroy();
    if (this._touch) this._canvas.style.touchAction = "";
    this._keyboardDriver?.destroy();
    this._renderDriver.destroy();
    this._selectionDriver?.destroy();
    this._selectionDriver = null;
    this._listeners.clear();
  }

  // ===========================================================================
  // RENDERING
  // ===========================================================================

  private _requestRender(): void {
    this._renderDriver.requestRender();
  }

  /**
   * Mark a shape as dirty for partial re-rendering
   */
  private _markShapeDirty(shapeOrId: DrawShape | string): void {
    const shape =
      typeof shapeOrId === "string"
        ? this._shapes.find((s) => s.id === shapeOrId)
        : shapeOrId;

    if (shape) {
      this._renderDriver.markShapeDirty(shape);
    }
  }

  /**
   * Mark multiple shapes as dirty for partial re-rendering
   */
  private _markShapesDirty(shapes: DrawShape[]): void {
    for (const shape of shapes) {
      this._renderDriver.markShapeDirty(shape);
    }
  }

  /**
   * Force full canvas redraw
   */
  private _forceFullRedraw(): void {
    this._renderDriver.forceFullRedraw();
  }

  // ===========================================================================
  // MOUSE HANDLERS (called by MouseDriver) - Unified dispatch
  // ===========================================================================

  private _getControllerContext(): ControllerContext<DrawShape> {
    // Filter to selectable shapes for hit testing
    const selectableShapes = filterSelectableShapes(this._shapes);
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- `scale` below is a getter
    const doodl = this;

    return {
      shapes: this._shapes,
      selectedIds: Array.from(this._selectedIds),
      getShape: (id) => this._shapes.find((s) => s.id === id),
      // Use spatial index for faster hit testing when enabled
      findShapeAtPoint: (p) => this._findShapeAtPointOptimized(p, selectableShapes),
      // Text extent is measured on the canvas, so selection and resize agree
      // with what is drawn.
      ctx: this._renderDriver.getMeasureContext(),
      // Read live: a controller keeps its context between pointer events, and
      // the scale can change in between
      get scale() {
        return doodl._view.scale;
      },
    };
  }

  /**
   * Find shape at point using spatial index for O(log n) performance
   */
  private _findShapeAtPointOptimized(
    point: Point,
    selectableShapes: DrawShape[]
  ): DrawShape | null {
    if (this._spatialIndex.size === 0) {
      // Fallback to linear scan
      return findTopmostShapeAtPoint(
        point,
        selectableShapes,
        hitToleranceUnits(this._view),
        this._renderDriver.getMeasureContext(),
        this._view
      );
    }

    // Get candidates from spatial index. The indexed bounds include the drawn
    // stroke width; a click is also hit by the tolerance outside them, so the
    // query reaches that far.
    const candidates = this._spatialIndex.queryPoint(
      point,
      hitToleranceUnits(this._view)
    );
    if (candidates.length === 0) {
      return null;
    }

    // Filter candidates to only selectable ones
    const selectableIds = new Set(selectableShapes.map((s) => s.id));
    const selectableCandidates = candidates.filter((c) =>
      selectableIds.has(c.id)
    );

    if (selectableCandidates.length === 0) {
      return null;
    }

    // Do precise hit testing on candidates (topmost first)
    // Sort by shape order to get topmost (candidates might not preserve order)
    const candidateIds = new Set(selectableCandidates.map((c) => c.id));
    const orderedCandidates = selectableShapes.filter((s) =>
      candidateIds.has(s.id)
    );

    // Find topmost shape at point (iterate from end)
    for (let i = orderedCandidates.length - 1; i >= 0; i--) {
      const shape = orderedCandidates[i]!;
      if (
        isPointInShape(
          point,
          shape,
          hitToleranceUnits(this._view),
          this._renderDriver.getMeasureContext(),
          this._view
        )
      ) {
        return shape;
      }
    }

    return null;
  }

  /**
   * Get edit state from select controller (if in edit mode)
   * Converts controller-specific state to generic ShapeEditState
   */
  private _getEditState(): import("./shapes").ShapeEditState | null {
    const selectController = this._controllers["select"];
    if (
      selectController &&
      "getVertexEditState" in selectController &&
      typeof selectController.getVertexEditState === "function"
    ) {
      const vertexState = selectController.getVertexEditState();
      if (vertexState) {
        // Convert to generic ShapeEditState
        return {
          shapeId: vertexState.shapeId,
          mode: "vertex",
          data: vertexState,
        };
      }
    }
    return null;
  }

  /**
   * Canvas size in shape coordinates, for the bounds policy. Read from the
   * size the render driver recorded (CSS pixels), not from canvas.width: the
   * buffer is physical (Math.round(logical * dpr)), so it is DPR times too
   * large, and at a fractional ratio dividing it back gives 400.8 for 401.
   */
  private _getLogicalBounds(): { width: number; height: number } {
    const { width, height, scale } = this._view;
    return { width: width / scale, height: height / scale };
  }

  /**
   * The shape under the bounds policy, or null (with a warning) when rejected.
   * Uses LOGICAL bounds (not pixel bounds): shapes are stored in logical
   * coordinates, so the bounds must match.
   */
  private _enforce(shape: DrawShape, rejected: string): DrawShape | null {
    const result = enforceShapeBounds(
      shape,
      this._getLogicalBounds(),
      this._boundsPolicy,
      this._renderDriver.getMeasureContext()
    );
    if (result.status === "rejected") {
      console.warn(`[Doodl] ${rejected}`, result.reason);
      return null;
    }
    return result.shape;
  }

  private _applyAction(action: ControllerAction<DrawShape>): void {
    // Selection-only: allow selection changes, ignore draw/transform mutations
    if (this._readOnly) {
      if (action.setSelection) {
        this._setSelection(action.setSelection);
      }
      return;
    }

    if (action.addShape) {
      const shape = this._enforce(action.addShape, "Shape rejected:");
      if (shape) this._addShape(shape);
    }
    if (action.setSelection) {
      this._setSelection(action.setSelection);
    }
    if (action.updateShapes) {
      const enforcedShapes = action.updateShapes
        .map((shape) => this._enforce(shape, "Shape update rejected:"))
        .filter((s): s is DrawShape => s !== null);

      if (enforcedShapes.length > 0) {
        this._updateShapes(enforcedShapes);
      }
    }
    if (action.preview !== undefined) {
      this._previewShape = action.preview;
    }
    if (action.clearPreview) {
      this._previewShape = null;
    }
  }

  private _updateShapes(updates: DrawShape[]): void {
    const current = new Map(this._shapes.map((s) => [s.id, s]));
    // A shape that is no longer on the canvas (deleted mid-drag) is skipped
    const shapes = updates.filter((s) => current.has(s.id));

    // Mark old bounds as dirty before update
    for (const shape of shapes) {
      this._markShapeDirty(current.get(shape.id)!);
    }

    // Re-extract text for updated geometric shapes (position may have changed)
    const processedShapes = shapes.map((shape) => {
      if (this._textLayer && shapeWantsCapturedText(shape)) {
        return this._extractAndStoreText(shape);
      }
      return shape;
    });

    // An update that changes no tracked shape is no undo step. A drag keeps
    // its first pre-change snapshot and pushes it once, at the end.
    const dragging = this._dragging;
    if (dragging) {
      for (const s of shapes) {
        if (!this._dragOrig.has(s.id)) this._dragOrig.set(s.id, current.get(s.id)!);
      }
    }
    if (
      !this._dragBase &&
      processedShapes.some((s) => {
        const old = current.get(s.id)!;
        return isTracked(old.behavior) && JSON.stringify(s) !== JSON.stringify(old);
      })
    ) {
      if (dragging) this._dragBase = this._createSnapshot();
      else this._pushUndo();
    }

    const updateMap = new Map(processedShapes.map((s) => [s.id, s]));
    this._shapes = this._shapes.map((s) => updateMap.get(s.id) ?? s);

    // Update spatial index for modified shapes
    for (const shape of processedShapes) {
      this._spatialIndex.upsert(shape);
    }

    // Mark new bounds as dirty after update
    this._markShapesDirty(processedShapes);

    this._emit("shapesChange", this._shapes);
  }

  private _handleMouseStart(point: Point, modifiers: DrawModifiers): void {
    this._modifiers = modifiers;
    // readOnly: only the select tool may handle pointer input
    const tool = this._readOnly ? "select" : this._tool;
    const config = TOOL_CONFIGS[tool];
    const controller = this._controllers[tool];
    if (!controller) return; // Tool not supported
    const style = config?.styleOverride ?? this._style;
    const context = this._getControllerContext();

    // A mouseup that never came leaves its drag open: it ends here
    this._endDrag(true);
    this._dragging = true;
    const action = controller.onStart(point, style, modifiers, context);
    this._applyAction(action);
    this._requestRender();
  }

  private _handleMouseMove(point: Point, modifiers: DrawModifiers): void {
    this._modifiers = modifiers;
    const controller = this._controllers[this._tool];
    if (!controller) return;

    const action = controller.onMove(point, modifiers);
    this._applyAction(action);
    this._requestRender();
  }

  private _handleMouseEnd(_point: Point, modifiers: DrawModifiers): void {
    this._modifiers = modifiers;
    const controller = this._controllers[this._tool];
    if (!controller) return;

    const action = controller.onEnd();
    this._applyAction(action);
    this._endDrag(true);
    this._requestRender();
  }

  private _handleDblClick(point: Point, modifiers: DrawModifiers): void {
    this._modifiers = modifiers;
    const controller = this._controllers[this._tool];
    if (!controller) return;

    // Check for onDblClick handler
    if (controller.onDblClick) {
      // Pass point and context for advanced controllers (e.g., vertex editing)
      const context = this._getControllerContext();
      const action = controller.onDblClick(point, modifiers, context);
      this._applyAction(action);
      this._requestRender();
    }
  }

  /**
   * Handle mouse hover (movement when not dragging)
   * Used for multi-click tools like polygon that need cursor tracking between clicks
   */
  private _handleMouseHover(point: Point, modifiers: DrawModifiers): void {
    this._modifiers = modifiers;
    const controller = this._controllers[this._tool];

    // Track hover state for dirty rect optimization (if select tool)
    if (this._tool === "select") {
      const selectableShapes = filterSelectableShapes(this._shapes);
      const hoveredShape = findTopmostShapeAtPoint(
        point,
        selectableShapes,
        hitToleranceUnits(this._view),
        this._renderDriver.getMeasureContext(),
        this._view
      );

      // Mark old and new hover shapes as dirty
      if (this._hoveredShapeId && this._hoveredShapeId !== hoveredShape?.id) {
        this._markShapeDirty(this._hoveredShapeId);
      }
      if (hoveredShape && hoveredShape.id !== this._hoveredShapeId) {
        this._markShapeDirty(hoveredShape);
      }

      this._hoveredShapeId = hoveredShape?.id ?? null;
    }

    // Forward hover to controller's onMove for preview updates
    // This enables rubber-band preview for multi-click tools like polygon
    const action = controller.onMove(point, modifiers);
    this._applyAction(action);
    this._requestRender();
  }

  // ===========================================================================
  // KEYBOARD HANDLER (called by KeyboardDriver)
  // ===========================================================================

  /**
   * Returns true when the command acted, so the KeyboardDriver cancels the
   * browser's default for the key. False leaves the key to the page.
   */
  private _handleKeyboardCommand(command: KeyboardCommand): boolean {
    switch (command) {
      case "undo":
        // undo() is false when readOnly or there is nothing to undo
        return this.undo();
      case "redo":
        return this.redo();
      case "delete":
        if (this._readOnly) return false;
        // First try controller's onKeyDown (e.g., vertex deletion)
        if (this._delegateKeyToController("Delete")) {
          return true;
        }
        // Fallback: delete selected shapes
        if (this._selectedIds.size > 0) {
          this.deleteSelected();
          return true;
        }
        return false;
      case "escape": {
        // First try controller's onKeyDown
        if (this._delegateKeyToController("Escape")) {
          return true;
        }
        // Fallback: cancel current operation (also in readOnly). Escape is
        // ours only when it cancelled a gesture (a pointer press, a drag) or
        // a preview (a polygon under way). Otherwise it belongs to the page
        // (a dialog, a menu, the studio's own panels), so we report false and
        // the driver leaves the event alone. A selection is never cleared by
        // Escape: every mounted instance gets the key.
        const gesture = this._gestureInProgress();
        this._cancelCurrentOperation();
        return gesture;
      }
    }
  }

  /** A pointer press or drag, or a preview (a polygon under way), is running */
  private _gestureInProgress(): boolean {
    return (
      this._mouseDriver.isActive() ||
      this._dragging ||
      this._previewShape !== null
    );
  }

  /**
   * Delegate key press to current controller
   * Returns true if controller handled the key
   */
  private _delegateKeyToController(key: string): boolean {
    const controller = this._controllers[this._tool];
    if (!controller?.onKeyDown) {
      return false;
    }

    const context = this._getControllerContext();
    const action = controller.onKeyDown(key, this._modifiers, context);

    // Check if action has any meaningful response
    const hasAction =
      action.addShape !== undefined ||
      action.setSelection !== undefined ||
      action.updateShapes !== undefined ||
      action.preview !== undefined ||
      action.clearPreview !== undefined;

    if (hasAction) {
      this._applyAction(action);
      this._requestRender();
      return true;
    }

    return false;
  }

  private _cancelCurrentOperation(): void {
    // Cancel all controllers
    for (const tool of Object.keys(this._controllers) as DrawTool[]) {
      this._controllers[tool]?.onCancel();
    }
    this._previewShape = null;
    this._mouseDriver.cancel();
    // A cancelled drag puts each shape it touched back and leaves no step
    const orig = this._dragOrig;
    if (orig.size) {
      this._shapes = this._shapes.map((s) => orig.get(s.id) ?? s);
      this._spatialIndex.rebuild(this._shapes);
      this._forceFullRedraw();
      this._emit("shapesChange", this._shapes);
      this._emitStateChange();
    }
    this._endDrag(false);
    this._requestRender();
  }

  /** End the drag; its changes become one undo step when `commit` */
  private _endDrag(commit: boolean): void {
    if (commit) this._flushDrag();
    this._dragging = false;
    this._dragBase = null;
    this._dragOrig.clear();
  }

  /** Settle the changes a drag made so far as an undo step */
  private _flushDrag(): void {
    if (this._dragBase) {
      this._historyDriver.push(this._dragBase);
      this._dragBase = null;
      this._dragOrig.clear();
    }
  }

  // ===========================================================================
  // HISTORY OPERATIONS
  // ===========================================================================

  private _pushUndo(): void {
    // A drag's step comes first: its snapshot is older than this one
    this._flushDrag();
    this._historyDriver.push(this._createSnapshot());
  }

  private _createSnapshot(): DrawShape[] {
    // Only include tracked shapes in snapshot
    const trackedShapes = filterTrackedShapes(this._shapes);
    return trackedShapes.map((s) => ({ ...s }));
  }

  // ===========================================================================
  // SHAPE OPERATIONS
  // ===========================================================================

  private _addShape(shape: DrawShape, pushHistory = true): void {
    let finalShape = shape;
    let shapesToRemove: string[] = [];

    // Extract and store text for geometric shapes (like text-highlight does)
    // This provides fallback text when DOM extraction fails (e.g., during zoom)
    if (this._textLayer && shapeWantsCapturedText(shape)) {
      finalShape =this._extractAndStoreText(finalShape);
    }

    // Inter-shape merge for text-highlight when enabled
    if (this._mergeHighlights && finalShape.type === "text-highlight") {
      const existingHighlights = this._shapes.filter(
        (s): s is TextHighlightShape => s.type === "text-highlight"
      );

      if (existingHighlights.length > 0) {
        const result = mergeWithExistingHighlights(
          finalShape as TextHighlightShape,
          existingHighlights
        );
        finalShape = result.shape;
        shapesToRemove = result.mergedIds;
      }
    }

    if (pushHistory) this._pushUndo();

    // Mark merged shapes as dirty before removal (they need to be redrawn as empty)
    if (shapesToRemove.length > 0) {
      for (const id of shapesToRemove) {
        this._markShapeDirty(id);
        this._spatialIndex.remove(id);
      }
      this._shapes = this._shapes.filter((s) => !shapesToRemove.includes(s.id));
    }

    this._shapes = [...this._shapes, finalShape];

    // Update spatial index
    this._spatialIndex.upsert(finalShape);

    // Mark new shape as dirty
    this._markShapeDirty(finalShape);

    this._emit("shapesChange", this._shapes);
    this._emitStateChange();
  }

  /**
   * Extract text from shape bounds and store in shape.text property
   *
   * Always updates text when DOM extraction is attempted, even if result is empty.
   * Empty text is a valid signal (shape is over a blank zone).
   */
  private _extractAndStoreText(shape: DrawShape): DrawShape {
    if (!this._textLayer) return shape;

    const extracted = extractShapeText(shape, {
      textLayer: this._textLayer,
      scale: this._view.scale,
    });

    // Always update text when extraction was attempted via DOM
    // Empty string is valid (shape over blank zone)
    if (extracted.source === "dom-intersection") {
      return { ...shape, text: extracted.content };
    }

    return shape;
  }

  private _setSelection(ids: string[]): void {
    // Mark old selection as dirty
    for (const id of this._selectedIds) {
      this._markShapeDirty(id);
    }

    // Update selection
    this._selectedIds = new Set(ids);

    // Mark new selection as dirty
    for (const id of ids) {
      this._markShapeDirty(id);
    }

    this._emit("selectionChange", ids);
    this._requestRender();
  }

  // ===========================================================================
  // PUBLIC API - SHAPES
  // ===========================================================================

  /**
   * Get persisted shapes (default behavior for save/export)
   *
   * Returns only shapes with persisted: true behavior.
   * Use getAllShapes() to get all shapes including ephemeral ones.
   */
  getShapes(): DrawShape[] {
    return filterPersistedShapes(this._shapes);
  }

  /**
   * Get all shapes including ephemeral (backdrop, transient, etc.)
   *
   * Use this for full state access. For save/export, use getShapes().
   */
  getAllShapes(): DrawShape[] {
    return [...this._shapes];
  }

  /**
   * Set all shapes. Text widths are measured afresh, so a shape edited in
   * place and passed back is re-measured; replacing a shape (`updateShape`,
   * or a new object) is the normal path.
   */
  setShapes(shapes: DrawShape[]): void {
    // Forget remembered text widths before the bounds policy measures them
    this._renderDriver.clearMeasureCache();
    const enforcedShapes = shapes
      .map((shape) => this._enforce(shape, "setShapes - shape rejected:"))
      .filter((s): s is DrawShape => s !== null);

    this._replaceShapes(enforcedShapes);
  }

  /**
   * Load a saved state's shapes: they replace the persisted shapes only, and
   * the temporary ones (search matches, backdrops: `persisted: false`) stay,
   * so `importJSON(exportJSON())` changes nothing on the canvas. A loaded shape
   * wins over a temporary one with the same id. No bounds policy.
   */
  private _loadShapes(loaded: DrawShape[]): void {
    // A load starts a fresh width map (see `setShapes`)
    this._renderDriver.clearMeasureCache();
    const ids = new Set(loaded.map((s) => s.id));
    const kept = this._shapes.filter(
      (s) => !isPersisted(s.behavior) && !ids.has(s.id)
    );
    this._replaceShapes([...loaded, ...kept]);
  }

  /**
   * Replace all shapes as they are (no bounds policy) and tell everyone.
   * `setShapes` enforces the policy first; loading a saved state does not.
   */
  private _replaceShapes(shapes: DrawShape[]): void {
    // A host (doodl-react-pdf on zoom or a find update) keeps the core in step
    // mid-gesture: the gesture goes on, the changes so far settle as a step.
    this._flushDrag();
    this._dragOrig.clear();
    this._shapes = shapes;
    this._selectedIds.clear();

    // Rebuild spatial index
    this._spatialIndex.rebuild(this._shapes);

    this._forceFullRedraw(); // Bulk change - force full redraw
    this._emit("shapesChange", this._shapes);
    this._emit("selectionChange", []);
    this._emitStateChange();
    this._requestRender();
  }

  /**
   * Set shapes with a specific behavior preset, replacing existing shapes of that behavior
   *
   * Useful for setting ephemeral shapes like search highlights without affecting user shapes.
   *
   * @param behaviorPreset - The behavior preset to match (e.g., "backdrop")
   * @param shapes - Shapes to set (will have behavior applied if not already set)
   */
  setShapesByBehavior(
    behaviorPreset: import("./types").ShapeBehaviorPreset,
    shapes: DrawShape[]
  ): void {
    // Remove existing shapes with this behavior
    const otherShapes = this._shapes.filter((s) => {
      const shapeBehavior = s.behavior;
      // Keep if behavior doesn't match
      if (typeof shapeBehavior === "string") {
        return shapeBehavior !== behaviorPreset;
      }
      // Keep if no behavior (defaults to interactive)
      if (!shapeBehavior) {
        return behaviorPreset !== "interactive";
      }
      // Keep if custom object (can't match preset name)
      return true;
    });

    // Add new shapes with behavior preset
    const newShapes = shapes.map((s) => ({
      ...s,
      behavior: s.behavior ?? behaviorPreset,
    }));

    this._shapes = [...otherShapes, ...newShapes];
    this._forceFullRedraw(); // Bulk change - force full redraw
    this._emit("shapesChange", this._shapes);
    this._emitStateChange();
    this._requestRender();
  }

  /**
   * Clear all shapes with a specific behavior preset
   *
   * @param behaviorPreset - The behavior preset to clear (e.g., "backdrop")
   */
  clearShapesByBehavior(
    behaviorPreset: import("./types").ShapeBehaviorPreset
  ): void {
    this.setShapesByBehavior(behaviorPreset, []);
  }

  /** Add a shape */
  addShape(shape: DrawShape): void {
    const newShape = { ...shape, id: shape.id || generateShapeId() };
    const result = this._enforce(newShape, "addShape rejected:");
    if (!result) return;

    this._addShape(result);
    this._requestRender();
  }

  /**
   * Update a shape: `updateShapes` of one. An unknown id or an update that
   * changes nothing makes no undo step, and a change of the shape's bounds
   * goes through the bounds policy.
   */
  updateShape(id: string, updates: Partial<DrawShape>): void {
    this.updateShapes([{ id, updates }]);
  }

  /**
   * Update several shapes as ONE undo step (a style bar restyling a
   * selection, a text edit). `shapesChange` fires once and the selection stays.
   * An unknown id is skipped, and a call that changes no shape is no step and
   * fires nothing. A shape whose bounds the update changes is held to the
   * canvas by the bounds policy (`"reject"` keeps it as it was); an update that
   * only restyles leaves a shape that sits past the edge where it is. Updates
   * of one id apply in order, and an update cannot change the id or the type.
   */
  updateShapes(updates: ShapeUpdate[]): void {
    const original = new Map(this._shapes.map((s) => [s.id, s]));
    const next = new Map<string, DrawShape>();
    const ctx = this._renderDriver.getMeasureContext();
    for (const { id, updates: patch } of updates) {
      const base = next.get(id) ?? original.get(id);
      if (!base) continue;
      let shape = { ...base, ...patch, id, type: base.type } as DrawShape;
      if (
        JSON.stringify(getShapeBounds(shape, ctx)) !==
        JSON.stringify(getShapeBounds(base, ctx))
      ) {
        const held = this._enforce(shape, "updateShapes rejected:");
        if (!held) continue;
        shape = held;
      }
      // Last, as drawing does: the text a geometric shape covers follows where it ended up
      if (this._textLayer && shapeWantsCapturedText(shape)) {
        shape =this._extractAndStoreText(shape);
      }
      next.set(id, shape);
    }
    const changed = [...next.values()].filter(
      (s) => JSON.stringify(s) !== JSON.stringify(original.get(s.id))
    );
    if (!changed.length) return;

    // Only a tracked shape makes a step; the snapshot is of the shapes as they are now
    if (changed.some((s) => isTracked(original.get(s.id)!.behavior))) {
      this._pushUndo();
    }
    for (const s of changed) this._markShapeDirty(original.get(s.id)!);
    const done = new Map(changed.map((s) => [s.id, s]));
    this._shapes = this._shapes.map((s) => done.get(s.id) ?? s);
    for (const s of changed) this._spatialIndex.upsert(s);
    this._markShapesDirty(changed);
    this._emit("shapesChange", this._shapes);
    this._emitStateChange();
    this._requestRender();
  }

  /** Remove a shape */
  removeShape(id: string): void {
    this._removeShapes([id]);
  }

  /** Remove shapes as one undo step: what `removeShape` and `deleteSelected` share */
  private _removeShapes(ids: string[]): void {
    // Mark the shapes as dirty before removal and take them out of the spatial index
    for (const id of ids) {
      this._markShapeDirty(id);
      this._spatialIndex.remove(id);
    }

    this._pushUndo();
    const removed = new Set(ids);
    this._shapes = this._shapes.filter((s) => !removed.has(s.id));
    for (const id of removed) this._selectedIds.delete(id);
    this._emit("shapesChange", this._shapes);
    this._emit("selectionChange", Array.from(this._selectedIds));
    this._emitStateChange();
    this._requestRender();
  }

  /** Clear all shapes */
  clearAll(): void {
    if (this._shapes.length > 0) {
      this._pushUndo();
    }
    this._shapes = [];
    this._selectedIds.clear();
    this._spatialIndex.clear();
    this._forceFullRedraw(); // Clear requires full redraw
    this._emit("shapesChange", []);
    this._emit("selectionChange", []);
    this._emitStateChange();
    this._requestRender();
  }

  /** Delete selected shapes */
  deleteSelected(): void {
    if (this._readOnly) return;
    if (this._selectedIds.size === 0) return;
    this._removeShapes([...this._selectedIds]);
  }

  // ===========================================================================
  // PUBLIC API - UNDO/REDO
  // ===========================================================================

  /** Check if undo is available */
  canUndo(): boolean {
    return !this._dragging && this._historyDriver.canUndo();
  }

  /** Check if redo is available */
  canRedo(): boolean {
    return !this._dragging && this._historyDriver.canRedo();
  }

  /** Undo last action */
  undo(): boolean {
    if (this._readOnly || this._dragging) return false;
    const previous = this._historyDriver.undo(this._createSnapshot());
    return previous !== null && this._restore(previous);
  }

  /** Redo last undone action */
  redo(): boolean {
    if (this._readOnly || this._dragging) return false;
    const next = this._historyDriver.redo(this._createSnapshot());
    return next !== null && this._restore(next);
  }

  /** Put a history snapshot back as the tracked shapes (undo and redo) */
  private _restore(snapshot: DrawShape[]): true {
    // Preserve non-tracked shapes (e.g., backdrop shapes like search highlights)
    const nonTrackedShapes = this._shapes.filter(
      (s) => !filterTrackedShapes([s]).length
    );
    // Same steps as any bulk replace: selection cleared, index rebuilt, full redraw
    this._replaceShapes([...nonTrackedShapes, ...snapshot]);
    return true;
  }

  /** Clear history */
  clearHistory(): void {
    this._historyDriver.clear();
  }

  // ===========================================================================
  // PUBLIC API - SELECTION
  // ===========================================================================

  /** Get selected shape IDs */
  getSelectedIds(): string[] {
    return Array.from(this._selectedIds);
  }

  /** Select shapes by ID */
  select(ids: string[]): void {
    this._setSelection(ids);
  }

  /** Select all shapes */
  selectAll(): void {
    this._setSelection(this._shapes.map((s) => s.id));
  }

  /** Deselect all shapes */
  deselectAll(): void {
    this._setSelection([]);
  }

  // ===========================================================================
  // PUBLIC API - PING (ephemeral visual effects)
  // ===========================================================================

  /**
   * Show a brief activation-frame animation over a shape.
   * Default type is border-trace `"ping"`; pass `type: "locateFlash"` (etc.)
   * or set `defaultActivationAnimation` for other presets.
   * Multiple effects on different shapes can coexist.
   * Re-pinging the same shape restarts its animation.
   * No-op when `enablePing` is false.
   */
  ping(shapeId: string, options?: PingOptions): void {
    if (!this._enablePing) return;

    const shape = this._shapes.find((s) => s.id === shapeId);
    if (!shape) return;

    const type =
      options?.type ?? this._defaultActivationAnimation;
    this._pingEffects.set(shapeId, {
      shapeId,
      startTime: performance.now(),
      duration: options?.duration ?? defaultDurationForAnimation(type),
      color: options?.color ?? defaultColorForAnimation(type),
      type,
    });

    this._forceFullRedraw();
    this._requestRender();
  }

  /** Whether activation-frame `ping()` animation is enabled */
  isPingEnabled(): boolean {
    return this._enablePing;
  }

  /** Enable/disable activation-frame `ping()` animation */
  setEnablePing(enablePing: boolean): void {
    this._enablePing = enablePing;
    if (!enablePing) {
      this._pingEffects.clear();
      this._forceFullRedraw();
      this._requestRender();
    }
  }

  /** Default animation type used when `ping()` omits `type` */
  getDefaultActivationAnimation(): ActivationAnimationType {
    return this._defaultActivationAnimation;
  }

  setDefaultActivationAnimation(type: ActivationAnimationType): void {
    this._defaultActivationAnimation = type;
  }

  /**
   * Return active (non-expired) effects and prune expired ones.
   */
  private _getActivePingEffects(): PingEffect[] {
    if (this._pingEffects.size === 0) return [];

    const now = performance.now();
    const active: PingEffect[] = [];

    for (const [id, effect] of this._pingEffects) {
      if (now - effect.startTime >= effect.duration) {
        this._pingEffects.delete(id);
      } else {
        active.push(effect);
      }
    }

    return active;
  }

  // ===========================================================================
  // PUBLIC API - TOOL & STYLE
  // ===========================================================================

  /** Get current tool */
  getTool(): DrawTool {
    return this._tool;
  }

  /** Set current tool */
  setTool(tool: DrawTool): void {
    // readOnly locks the tool to select (selection-only)
    const nextTool = this._readOnly ? "select" : tool;
    if (nextTool === this._tool) return;
    this._cancelCurrentOperation();
    this._tool = nextTool;
    this._hoveredShapeId = null;
    this._forceFullRedraw();
    this._emit("toolChange", nextTool);
    this._updateCursor();
    this._updateTouchAction();
    this._updateSelectionDriver();
  }

  private _updateSelectionDriver(): void {
    if (!this._selectionDriver) return;

    // Enable for both highlight and unhighlight tools
    const isTextSelectionTool =
      this._tool === "text-highlight" || this._tool === "text-unhighlight";

    if (isTextSelectionTool && !this._readOnly) {
      this._selectionDriver.enable();
    } else {
      this._selectionDriver.disable();
    }
  }

  /** Get current style */
  getStyle(): ShapeStyle {
    return { ...this._style };
  }

  /** Set current style */
  setStyle(style: Partial<ShapeStyle>): void {
    this._style = { ...this._style, ...style };
    this._emit("styleChange", this._style);
  }

  /** Get the text style used for new text */
  getTextStyle(): TextStyle {
    return { ...this._textStyle };
  }

  /**
   * Change the text style for new text (font family, size, weight, style,
   * alignment, colour, opacity). Like `setStyle`, it never touches shapes
   * that are already placed or selected: change those with `updateShape`.
   * Invalid values are ignored; `color: undefined` makes new text follow the
   * drawing fill again. Fires `textStyleChange` when the style changed.
   *
   * The library loads no fonts. With a web font, load it first
   * (`await document.fonts.load(...)`) and call `remeasureText()` after it
   * loads if text that uses it was already placed.
   */
  setTextStyle(style: Partial<TextStyle>): void {
    const prev = this._textStyle;
    const next = mergeTextStyle(prev, style);
    const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
    const changed = [...keys].some(
      (k) => prev[k as keyof TextStyle] !== next[k as keyof TextStyle]
    );
    this._textStyle = next;
    if (changed) this._emit("textStyleChange", this.getTextStyle());
  }

  /**
   * Re-measure every text shape and redraw. Text extents are computed from
   * the canvas, not stored, so this only drops cached widths: call it after
   * a font that placed text uses has finished loading. It changes no shape
   * and adds no undo entry.
   */
  remeasureText(): void {
    this._renderDriver.clearMeasureCache();
    this._spatialIndex.rebuild(this._shapes);
    this._forceFullRedraw();
    this._requestRender();
  }

  private _updateCursor(): void {
    const config = TOOL_CONFIGS[this._tool];
    this._canvas.style.cursor = config?.cursor ?? "default";
  }

  /**
   * The canvas's `touch-action` by the tool (see `touchActionFor`): the page
   * scrolls and zooms under a finger with Select and in readOnly; a touch that
   * lands on something to drag is claimed at the finger-down instead
   * (`_ownsTouch`).
   */
  private _updateTouchAction(): void {
    if (!this._touch) return; // `touch: false`: the canvas's own value stays
    this._canvas.style.touchAction = touchActionFor(
      this._readOnly || this._tool === "select"
    );
  }

  /**
   * Whether a touch or pen press at `point` is ours (a draw, or a drag of
   * what is selected) or the browser's (a scroll, a pinch): the driver asks
   * at the finger-down.
   */
  private _ownsTouch(point: Point): boolean {
    if (this._readOnly) return false; // nothing to drag: a tap still selects
    if (this._tool !== "select") return true;
    const select = this._controllers["select"];
    return (
      select instanceof SelectController &&
      !!select.grabsPoint(point, this._getControllerContext())
    );
  }

  // ===========================================================================
  // PUBLIC API - STATE
  // ===========================================================================

  /**
   * Get the drawing as a `doodl.state` document.
   *
   * Holds the persisted shapes only (as `getShapes()`): ephemeral shapes such as
   * search highlights are not part of a saved drawing. Use `getAllShapes()` for
   * everything on the canvas.
   */
  getState(): DrawingState {
    const now = new Date().toISOString();
    return {
      format: DRAWING_STATE_FORMAT,
      version: DRAWING_STATE_VERSION,
      shapeVersion: SHAPE_VERSION,
      shapes: this.getShapes(),
      metadata: {
        createdAt: now,
        modifiedAt: now,
      },
    };
  }

  /**
   * Set full drawing state.
   *
   * Reads it like `importJSON`: a state saved by an earlier doodl is converted,
   * invalid shapes are dropped, and a state from a newer doodl throws a
   * `StateError`. Shapes load exactly as stored; the bounds policy is not
   * applied (it is for drawing and editing). `setShapes` still applies it.
   * Temporary (non-persisted) shapes already on the canvas stay.
   */
  setState(state: DrawingState): void {
    const { state: read, dropped } = readState(state);
    warnDroppedShapes(dropped);
    this._loadShapes(read.shapes);
  }

  /** Export state as JSON string (a `doodl.state` document, persisted shapes only) */
  exportJSON(): string {
    return JSON.stringify(this.getState(), null, 2);
  }

  /**
   * Import state from a JSON string.
   *
   * Accepts a `doodl.state` document, a file saved by an earlier release (with
   * or without `format` and `version`), or just `{ "shapes": [...] }`. Earlier
   * versions are converted, shapes that are not valid are dropped, and shapes
   * load exactly as stored (the bounds policy is not applied). Fields that
   * hand-written shapes may leave out (`closed`, `fontSize`, `fontFamily`, a
   * highlight's `text`, `id`) are filled; geometry never is. Dropped shapes are
   * also logged with `console.warn`. Temporary (non-persisted) shapes already
   * on the canvas stay.
   *
   * @returns `version`, the version the file was written in, and `dropped`, how
   * many invalid shapes were left out
   * @throws StateError for text that is not JSON or not a drawing, and for a
   * file made by a newer doodl ("made by a newer doodl")
   */
  importJSON(json: string): { version: number; dropped: number } {
    const { state, version, dropped } = readStateJSON(json);
    warnDroppedShapes(dropped);
    this._loadShapes(state.shapes);
    return { version, dropped };
  }

  // ===========================================================================
  // PUBLIC API - OPTIONS
  // ===========================================================================

  /** Set scale factor */
  setScale(scale: number): void {
    this._renderDriver.setScale(scale); // Sets the shared view; also forces full redraw
    // Drawn stroke widths (screen-space, floored) changed: so did the indexed bounds
    this._spatialIndex.rebuild(this._shapes);
    this._selectionDriver?.setScale(scale);
  }

  /**
   * Change the cap on the device pixel ratio the canvas buffer is sized by (the
   * `performanceConfig.rendering.maxDevicePixelRatio` option; `undefined` or a
   * value that is not a positive finite number: no cap). The buffer is resized
   * and everything is redrawn at once; the shapes, the selection and the
   * history are untouched, and so are the CSS size and pointer input.
   */
  setMaxDevicePixelRatio(ratio: number | undefined): void {
    this._renderDriver.setMaxDevicePixelRatio(ratio);
  }

  /**
   * Change the thinnest a stroke is drawn, in CSS pixels (the `minStrokePx`
   * option; `undefined`, 0 or a value that is not a positive finite number: no
   * floor). Display only: stored widths are not changed. The marks are redrawn
   * and hit tests use the new width.
   */
  setMinStrokePx(px: number | undefined): void {
    this._renderDriver.setMinStrokePx(toMinStrokePx(px)); // Sets the shared view
    // Drawn stroke widths changed: so did the indexed bounds (as in `setScale`)
    this._spatialIndex.rebuild(this._shapes);
    this._requestRender();
  }

  /**
   * Set canvas dimensions (logical CSS pixels)
   *
   * This properly handles DPR for crisp Retina rendering.
   * The canvas buffer will be sized at physical pixel resolution
   * when high-DPI mode is enabled.
   *
   * @param width - Logical width in CSS pixels
   * @param height - Logical height in CSS pixels
   */
  setDimensions(width: number, height: number): void {
    this._renderDriver.setDimensions(width, height);
  }

  /**
   * Get canvas dimensions (logical CSS pixels)
   */
  getDimensions(): { width: number; height: number } {
    return this._renderDriver.getDimensions();
  }

  /** Set background color */
  setBackgroundColor(color: string): void {
    this._renderDriver.setBackgroundColor(color);
  }

  /**
   * Selection-only mode: keep pointer selection, block draw/edit/drag/resize.
   */
  setReadOnly(readOnly: boolean): void {
    if (this._readOnly === readOnly) return;
    this._readOnly = readOnly;
    // Keep drivers enabled so click-to-select still works
    this._mouseDriver.setDisabled(false);
    this._keyboardDriver?.setDisabled(false);
    this._cancelCurrentOperation();
    if (readOnly && this._tool !== "select") {
      this.setTool("select");
    }
    this._updateTouchAction();
    this._updateSelectionDriver();
    this._forceFullRedraw();
    this._requestRender();
  }

  /** Whether selection-only (readOnly) mode is active */
  isReadOnly(): boolean {
    return this._readOnly;
  }

  /** Force re-render */
  render(): void {
    this._requestRender();
  }

  /** Enable/disable mouse input clamping to canvas bounds */
  setClampInput(clamp: boolean): void {
    this._mouseDriver.setClamp(clamp);
  }

  /** Set bounds policy for shapes */
  setBoundsPolicy(policy: BoundsPolicy): void {
    this._boundsPolicy = policy;
  }

  /** Get current bounds policy */
  getBoundsPolicy(): BoundsPolicy {
    return this._boundsPolicy;
  }

  // ===========================================================================
  // PUBLIC API - TEXT LAYER (for text-highlight tool)
  // ===========================================================================

  /** Set text layer element for text-highlight tool and text extraction */
  setTextLayer(textLayer: HTMLElement): void {
    // Store reference for text extraction
    this._textLayer = textLayer;

    // Destroy existing driver
    this._selectionDriver?.destroy();
    this._selectionDriver = null;

    // Create new driver
    this._createSelectionDriver(textLayer);
    this._updateSelectionDriver();
  }

  /** Clear text layer (disables text-highlight functionality and text extraction) */
  clearTextLayer(): void {
    this._textLayer = null;
    this._selectionDriver?.destroy();
    this._selectionDriver = null;
  }

  /** Check if text layer is set */
  hasTextLayer(): boolean {
    return this._textLayer !== null;
  }

  /** Get current text layer element */
  getTextLayer(): HTMLElement | null {
    return this._textLayer;
  }

  // ===========================================================================
  // EVENTS
  // ===========================================================================

  /** Subscribe to an event */
  on<T extends EventName>(event: T, callback: DoodlEvents[T]): void {
    if (!this._listeners.has(event)) {
      this._listeners.set(event, new Set());
    }
    this._listeners.get(event)!.add(callback as EventCallback<EventName>);
  }

  /** Unsubscribe from an event */
  off<T extends EventName>(event: T, callback: DoodlEvents[T]): void {
    this._listeners.get(event)?.delete(callback as EventCallback<EventName>);
  }

  private _emit<T extends EventName>(
    event: T,
    data: Parameters<DoodlEvents[T]>[0]
  ): void {
    const callbacks = this._listeners.get(event);
    if (callbacks) {
      for (const cb of callbacks) {
        (cb as (arg: Parameters<DoodlEvents[T]>[0]) => void)(data);
      }
    }
  }

  private _emitStateChange(): void {
    this._emit("stateChange", this.getState());
  }
}

/**
 * Create a new Doodl instance
 */
export function createDoodl(
  canvas: HTMLCanvasElement,
  options?: DoodlOptions
): Doodl {
  return new Doodl(canvas, options);
}
