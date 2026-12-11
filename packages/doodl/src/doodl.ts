/**
 * Doodl - Vanilla canvas drawing and annotation library
 *
 * A framework-agnostic drawing runtime for one canvas. Since the page-aware
 * rework it is a one-page AnnotationDocument (page "main") shown by one
 * PageView, with the document's keys bound on `window`:
 * - the document owns shapes, selection, tool, style, the gesture and history;
 * - the page view renders, hit-tests and turns pointer input into gestures;
 * - a gesture (draw, move, resize, vertex drag) commits once, as one undoable
 *   transaction, on pointer-up.
 *
 * Can be used with any framework or vanilla JS.
 */

import type { SelectionDriverOptions } from "./drivers";
import type { ActivationAnimationType } from "./effects/activation-animation";
import type { PingOrder, PingTiming } from "./effects/ping-plan";

export type { PingOrder, PingTiming } from "./effects/ping-plan";

export type {
  ActivationAnimationFrame,
  ActivationAnimationRenderer,
  ActivationAnimationType,
  ActivationLayerFrame,
  ActivationLayerRenderer,
  ActivationLayerShape,
  BuiltinActivationAnimation,
} from "./effects/activation-animation";
export {
  defaultColorForAnimation,
  defaultDurationForAnimation,
  getActivationAnimationRenderer,
  getActivationLayerRenderer,
  registerActivationAnimation,
} from "./effects/activation-animation";
import {
  createAnnotationDocument,
  type AnnotationDocument,
} from "./document/annotation-document";
import { bindDocumentInput } from "./document/input-binder";
import type { DocShape, ShapeClickEvent } from "./document/types";
import { createPageView, type PageView } from "./page-view";
import { enforceShapeBounds, filterPersistedShapes } from "./shapes";
import {
  mergeWithExistingHighlights,
  type TextHighlightShape,
} from "./shapes/text-highlight";
import type {
  DoodlPerformanceConfig,
  DrawingState,
  DrawShape,
  DrawTool,
  ShapeBehaviorPreset,
  ShapeStyle,
} from "./types";
import {
  DEFAULT_SHAPE_STYLE,
  DRAWING_STATE_VERSION,
  generateShapeId,
} from "./types";
import type { BoundsPolicy } from "./types/bounds-policy";

/** The one page of a standalone Doodl document. */
const MAIN_PAGE = "main";

/** Shapes as Doodl hands them out: the document's internal page tag removed. */
function untag(shape: DocShape): DrawShape {
  const { pageId: _pageId, ...rest } = shape;
  return rest as DrawShape;
}

export interface DoodlOptions {
  /** Initial drawing state */
  initialState?: DrawingState;
  /** Initial tool */
  initialTool?: DrawTool;
  /** Initial style */
  initialStyle?: ShapeStyle;
  /** Background color */
  backgroundColor?: string;
  /** Scale factor for rendering */
  scale?: number;
  /**
   * Selection-only mode (default: false).
   * Disables drawing, drag, resize, delete, and history mutations.
   * Pointer selection and programmatic `select()` still work.
   */
  readOnly?: boolean;
  /**
   * Allow activation-frame `ping()` animation (default: true).
   * When false, `ping()` is a no-op (locate/select still work).
   */
  enablePing?: boolean;
  /**
   * Default activation animation when `ping()` omits `type` (default: `"ping"`).
   * Built-ins: `"ping"` | `"locateFlash"` | `"pulse"` | `"ring"` | `"halo"` |
   * `"spotlight"` | `"sweep"`. Custom names via
   * `registerActivationAnimation()`.
   */
  defaultActivationAnimation?: ActivationAnimationType;
  /** Text layer element for text-highlight tool (optional) */
  textLayer?: HTMLElement;
  /** Selection driver options */
  selectionOptions?: Omit<SelectionDriverOptions, "scale">;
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
  /** Fired on any state change */
  stateChange: (state: DrawingState) => void;
  /** Fired when history changes (undo/redo availability) */
  historyChange: (state: { canUndo: boolean; canRedo: boolean }) => void;
  /**
   * Fired when a clickable non-selectable mark receives a plain click in the
   * select tool (including `readOnly: true`). Standalone `Doodl` uses page id `"main"`.
   */
  shapeClick: (event: ShapeClickEvent) => void;
}

export interface PingOptions {
  /**
   * Animation preset (default: doodl `defaultActivationAnimation`, else `"ping"`).
   * - `"ping"`: border-trace comet (historical default)
   * - `"locateFlash"`: expanding box-shadow flash (console pre-doodl locate)
   * - `"pulse"`: soft expanding outline
   * - `"ring"`: a square outline draws itself clockwise, holds, fades
   * - `"halo"`: a soft glowing halo grows from the edge and fades
   * - `"spotlight"`: the canvas dims around the shapes, one dim for all
   * - `"sweep"`: a bar under the shape runs left to right, holds, fades
   * Custom ids work after `registerActivationAnimation(name, renderer)`.
   */
  type?: ActivationAnimationType;
  /**
   * Duration in milliseconds, any positive number (default depends on `type`).
   * With several shapes it is each shape's own run.
   */
  duration?: number;
  /** RGB color tuple (default depends on `type`) */
  color?: [number, number, number];
  /**
   * Second RGB colour for tints and glows (`"halo"` fills and glows with it).
   * Falls back to `color`.
   */
  fill?: [number, number, number];
  /**
   * How several shapes (an array passed to `ping()`) play (default `"together"`):
   * - `"together"`: all start at once
   * - `"sequence"`: one after another, `stagger` ms apart
   * - `"lead"`: the first plays the effect, the others a quieter version
   *   (a still outline at low alpha, no motion), all at once
   */
  timing?: PingTiming;
  /** Gap in ms between shapes for `timing: "sequence"` (default 150). */
  stagger?: number;
  /**
   * The order several shapes play in (default `"reading"`):
   * - `"reading"`: by shape bounds, top to bottom, then left to right
   * - `"given"`: the order of the ids passed to `ping()`
   */
  order?: PingOrder;
  /**
   * Hold a plain outline for the duration instead of any motion: no animation,
   * no dim, no stagger. When omitted it follows the `prefers-reduced-motion`
   * media query at the time of the call. Without `duration` the outline holds
   * 1200 ms.
   */
  reducedMotion?: boolean;
}

type EventName = keyof DoodlEvents;
type EventCallback<T extends EventName> = DoodlEvents[T];

// =============================================================================
// DOODL
// =============================================================================

export class Doodl {
  private _doc: AnnotationDocument;
  private _view: PageView;
  private _unbindInput: () => void;
  private _unsubscribe: (() => void)[] = [];
  private _mergeHighlights: boolean;
  private _exportCache: { source: readonly DocShape[]; shapes: DrawShape[] } | null =
    null;

  // Events
  private _listeners: Map<EventName, Set<EventCallback<EventName>>> = new Map();

  constructor(canvas: HTMLCanvasElement, options: DoodlOptions = {}) {
    this._mergeHighlights = options.mergeHighlights ?? true;
    const readOnly = options.readOnly ?? false;

    // readOnly is selection-only: the tool is locked to select.
    this._doc = createAnnotationDocument({
      tool: readOnly ? "select" : (options.initialTool ?? "select"),
      style: options.initialStyle ?? { ...DEFAULT_SHAPE_STYLE },
      readOnly,
    });

    // The view defines page "main" as the canvas CSS size / scale (page units).
    this._view = createPageView(this._doc, MAIN_PAGE, canvas, {
      scale: options.scale ?? 1,
      textLayer: options.textLayer ?? null,
      backgroundColor: options.backgroundColor ?? "transparent",
      performanceConfig: options.performanceConfig,
      selectionOptions: options.selectionOptions,
      mergeHighlights: this._mergeHighlights,
      clampInput: options.clampInput ?? true,
      boundsPolicy: options.boundsPolicy ?? "constrain",
      enablePing: options.enablePing ?? true,
      defaultActivationAnimation: options.defaultActivationAnimation ?? "ping",
      syncPageSize: true,
    });

    const initial = options.initialState?.shapes ?? [];
    if (initial.length > 0) {
      this._doc.setPageShapes(MAIN_PAGE, initial, { origin: "init" });
    }

    // Keys anywhere on the page reach this canvas, as before (no select-all/nudge).
    this._unbindInput = bindDocumentInput(this._doc, null, {
      keyTarget: "window",
      extendedKeys: false,
    });

    const doc = this._doc;
    this._unsubscribe.push(
      doc.on("shapesChange", () => {
        this._emit("shapesChange", this._shapesOut());
        this._emitStateChange();
      }),
      doc.on("selectionChange", (event) => {
        this._emit("selectionChange", [...event.ids]);
      }),
      doc.on("toolChange", (tool) => this._emit("toolChange", tool)),
      doc.on("styleChange", (style) => this._emit("styleChange", { ...style })),
      doc.on("historyChange", (state) =>
        this._emit("historyChange", {
          canUndo: state.canUndo,
          canRedo: state.canRedo,
        })
      ),
      doc.on("shapeClick", (event) => this._emit("shapeClick", event))
    );
  }

  /** All shapes of the page, untagged (cached per page version). */
  private _shapesOut(): DrawShape[] {
    const source = this._doc.getPageShapes(MAIN_PAGE);
    if (this._exportCache?.source !== source) {
      this._exportCache = { source, shapes: source.map(untag) };
    }
    return [...this._exportCache.shapes];
  }

  private _pageSize(): { width: number; height: number } {
    return this._view.getPageSize();
  }

  /** Apply the bounds policy against the page (page units, not device pixels). */
  private _enforce(shape: DrawShape, context: string): DrawShape | null {
    const result = enforceShapeBounds(
      shape,
      this._pageSize(),
      this._view.getBoundsPolicy()
    );
    if (result.status === "rejected") {
      console.warn(`[Doodl] ${context} rejected:`, result.reason);
      return null;
    }
    return result.shape;
  }

  // ===========================================================================
  // LIFECYCLE
  // ===========================================================================

  /**
   * Destroy and cleanup resources
   */
  destroy(): void {
    this._unbindInput();
    this._view.destroy();
    for (const off of this._unsubscribe) off();
    this._unsubscribe = [];
    this._listeners.clear();
  }

  /**
   * The one-page document behind this canvas (page id `"main"`): its selection,
   * history and commands, for hosts that wire their own buttons.
   */
  getDocument(): AnnotationDocument {
    return this._doc;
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
    return filterPersistedShapes(this._shapesOut());
  }

  /**
   * Get all shapes including ephemeral (backdrop, transient, etc.)
   *
   * Use this for full state access. For save/export, use getShapes().
   */
  getAllShapes(): DrawShape[] {
    return this._shapesOut();
  }

  /**
   * Set all shapes (a host sync: no history, text kept as given). Marks that
   * stay in the list stay selected; selected marks that are gone drop out of
   * the selection. Always emits `shapesChange`; emits `selectionChange` only
   * when the selection changed.
   */
  setShapes(shapes: DrawShape[]): void {
    const enforced = shapes
      .map((shape) => this._enforce(shape, "setShapes - shape"))
      .filter((s): s is DrawShape => s !== null);
    this._syncShapes(enforced);
  }

  /** Replace the page's shapes without history; emit `shapesChange` even when nothing changed. */
  private _syncShapes(shapes: DrawShape[]): void {
    const changed = this._doc.setPageShapes(MAIN_PAGE, shapes, { origin: "host" });
    if (!changed) {
      this._emit("shapesChange", this._shapesOut());
      this._emitStateChange();
    }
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
    behaviorPreset: ShapeBehaviorPreset,
    shapes: DrawShape[]
  ): void {
    // Remove existing shapes with this behavior
    const otherShapes = this._shapesOut().filter((s) => {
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

    this._syncShapes([...otherShapes, ...newShapes]);
  }

  /**
   * Clear all shapes with a specific behavior preset
   *
   * @param behaviorPreset - The behavior preset to clear (e.g., "backdrop")
   */
  clearShapesByBehavior(behaviorPreset: ShapeBehaviorPreset): void {
    this.setShapesByBehavior(behaviorPreset, []);
  }

  /**
   * Add a shape (one undoable step). The shape keeps the text it carries: text
   * is captured from the text layer only for marks a person draws or edits.
   * A text highlight is merged with the highlights it overlaps.
   */
  addShape(shape: DrawShape): void {
    const enforced = this._enforce(
      { ...shape, id: shape.id || generateShapeId() },
      "addShape"
    );
    if (!enforced) return;

    let final = enforced;
    let mergedIds: string[] = [];
    if (this._mergeHighlights && final.type === "text-highlight") {
      const existing = this._doc
        .getPageShapes(MAIN_PAGE)
        .filter((s): s is DocShape & TextHighlightShape => s.type === "text-highlight");
      if (existing.length > 0) {
        const result = mergeWithExistingHighlights(final as TextHighlightShape, existing);
        final = result.shape;
        mergedIds = result.mergedIds;
      }
    }
    const added = final;
    this._doc.transact(
      "Add",
      (tx) => {
        for (const id of mergedIds) tx.remove(id, MAIN_PAGE);
        tx.add(MAIN_PAGE, added);
      },
      { origin: "host", bypassReadOnly: true }
    );
  }

  /** Update a shape (one undoable step; its text is kept as given) */
  updateShape(id: string, updates: Partial<DrawShape>): void {
    this._doc.transact(
      "Update",
      (tx) => {
        const current = tx.get(id, MAIN_PAGE);
        if (current) tx.update({ ...current, ...updates, id } as DrawShape, MAIN_PAGE);
      },
      { origin: "host", bypassReadOnly: true }
    );
  }

  /** Remove a shape (one undoable step) */
  removeShape(id: string): void {
    this._doc.transact("Remove", (tx) => tx.remove(id, MAIN_PAGE), {
      origin: "host",
      bypassReadOnly: true,
    });
  }

  /** Clear all shapes (one undoable step for the tracked ones) */
  clearAll(): void {
    const ids = this._doc.getPageShapes(MAIN_PAGE).map((s) => s.id);
    const tx = this._doc.transact(
      "Clear",
      (b) => {
        for (const id of ids) b.remove(id, MAIN_PAGE);
        b.select([]);
      },
      { origin: "host", bypassReadOnly: true }
    );
    if (!tx && ids.length === 0) {
      this._emit("shapesChange", []);
      this._emitStateChange();
    }
  }

  /** Delete selected shapes (one undoable step) */
  deleteSelected(): void {
    this._doc.deleteSelected();
  }

  // ===========================================================================
  // PUBLIC API - UNDO/REDO
  // ===========================================================================

  /** Check if undo is available */
  canUndo(): boolean {
    return this._doc.canUndo();
  }

  /** Check if redo is available */
  canRedo(): boolean {
    return this._doc.canRedo();
  }

  /**
   * Undo the last action. Only that action's changes are reverted (shapes the
   * host set since are kept) and the selection returns to what it was before it.
   */
  undo(): boolean {
    return this._doc.undo();
  }

  /** Redo last undone action */
  redo(): boolean {
    return this._doc.redo();
  }

  /** Clear history */
  clearHistory(): void {
    this._doc.clearHistory();
  }

  // ===========================================================================
  // PUBLIC API - SELECTION
  // ===========================================================================

  /** Get selected shape IDs */
  getSelectedIds(): string[] {
    return [...this._doc.getSelection().ids];
  }

  /** Select shapes by ID (ids that are not selectable shapes are dropped) */
  select(ids: string[]): void {
    this._doc.select(ids, { origin: "host" });
  }

  /** Select all selectable shapes */
  selectAll(): void {
    this._doc.selectAll({ pageId: MAIN_PAGE, origin: "host" });
  }

  /** Deselect all shapes */
  deselectAll(): void {
    this._doc.clearSelection("host");
  }

  // ===========================================================================
  // PUBLIC API - PING (ephemeral visual effects)
  // ===========================================================================

  /**
   * Show a brief activation-frame animation over one shape, or over several.
   * Default type is border-trace `"ping"`; pass `type: "locateFlash"` (etc.)
   * or set `defaultActivationAnimation` for other presets.
   *
   * Pass an array of ids to play them as one run: `timing` says whether they
   * start together, one after another (`stagger` ms apart) or with the first
   * leading and the others quiet, and `order` says in which order. Ids that
   * name no shape are skipped.
   *
   * Multiple effects on different shapes can coexist.
   * Re-pinging the same shape restarts its animation.
   * No-op when `enablePing` is false.
   */
  ping(target: string | readonly string[], options?: PingOptions): void {
    if (!this._view.isPingEnabled()) return;
    this._doc.ping(target, options);
  }

  /** Whether activation-frame `ping()` animation is enabled */
  isPingEnabled(): boolean {
    return this._view.isPingEnabled();
  }

  /** Enable/disable activation-frame `ping()` animation */
  setEnablePing(enablePing: boolean): void {
    this._view.setEnablePing(enablePing);
  }

  /** Default animation type used when `ping()` omits `type` */
  getDefaultActivationAnimation(): ActivationAnimationType {
    return this._view.getDefaultActivationAnimation();
  }

  setDefaultActivationAnimation(type: ActivationAnimationType): void {
    this._view.setDefaultActivationAnimation(type);
  }

  // ===========================================================================
  // PUBLIC API - TOOL & STYLE
  // ===========================================================================

  /** Get current tool */
  getTool(): DrawTool {
    return this._doc.tool;
  }

  /**
   * Set current tool. An open polygon with 3+ points is finished, a shorter
   * one dropped; any other gesture in progress is cancelled.
   */
  setTool(tool: DrawTool): void {
    // readOnly locks the tool to select (selection-only)
    this._doc.setTool(this._doc.readOnly ? "select" : tool);
  }

  /** Get current style */
  getStyle(): ShapeStyle {
    return { ...this._doc.style };
  }

  /** Set current style */
  setStyle(style: Partial<ShapeStyle>): void {
    this._doc.setStyle({ ...this._doc.style, ...style });
  }

  // ===========================================================================
  // PUBLIC API - STATE
  // ===========================================================================

  /** Get full drawing state */
  getState(): DrawingState {
    return {
      version: DRAWING_STATE_VERSION,
      shapes: this._shapesOut(),
      metadata: {
        createdAt: new Date().toISOString(),
        modifiedAt: new Date().toISOString(),
      },
    };
  }

  /** Set full drawing state */
  setState(state: DrawingState): void {
    this.setShapes(state.shapes);
  }

  /** Export state as JSON string */
  exportJSON(): string {
    return JSON.stringify(this.getState(), null, 2);
  }

  /** Import state from JSON string */
  importJSON(json: string): void {
    const state = JSON.parse(json) as DrawingState;
    this.setState(state);
  }

  // ===========================================================================
  // PUBLIC API - OPTIONS
  // ===========================================================================

  /** Set scale factor (canvas CSS pixels per page unit) */
  setScale(scale: number): void {
    this._view.setScale(scale);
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
    this._view.setDimensions(width, height);
  }

  /**
   * Get canvas dimensions (logical CSS pixels)
   */
  getDimensions(): { width: number; height: number } {
    return this._view.getDimensions();
  }

  /** Set background color */
  setBackgroundColor(color: string): void {
    this._view.setBackgroundColor(color);
  }

  /**
   * Selection-only mode: keep pointer selection, block draw/edit/drag/resize.
   */
  setReadOnly(readOnly: boolean): void {
    if (this._doc.readOnly === readOnly) return;
    this._doc.setReadOnly(readOnly);
    if (readOnly && this._doc.tool !== "select") {
      this._doc.setTool("select");
    }
  }

  /** Whether selection-only (readOnly) mode is active */
  isReadOnly(): boolean {
    return this._doc.readOnly;
  }

  /** Force re-render */
  render(): void {
    this._view.render();
  }

  /** Enable/disable pointer input clamping to the page */
  setClampInput(clamp: boolean): void {
    this._view.setClampInput(clamp);
  }

  /** Set bounds policy for shapes */
  setBoundsPolicy(policy: BoundsPolicy): void {
    this._view.setBoundsPolicy(policy);
  }

  /** Get current bounds policy */
  getBoundsPolicy(): BoundsPolicy {
    return this._view.getBoundsPolicy();
  }

  // ===========================================================================
  // PUBLIC API - TEXT LAYER (for text-highlight tool)
  // ===========================================================================

  /** Set text layer element for text-highlight tool and text extraction */
  setTextLayer(textLayer: HTMLElement): void {
    this._view.setTextLayer(textLayer);
  }

  /** Clear text layer (disables text-highlight functionality and text extraction) */
  clearTextLayer(): void {
    this._view.setTextLayer(null);
  }

  /** Check if text layer is set */
  hasTextLayer(): boolean {
    return this._view.getTextLayer() !== null;
  }

  /** Get current text layer element */
  getTextLayer(): HTMLElement | null {
    return this._view.getTextLayer();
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
