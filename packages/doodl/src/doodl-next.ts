/**
 * The `Doodl` facade on the document (engine stage 6a).
 *
 * The whole public API of `Doodl` and its events, run on one `DocumentCore` (one page,
 * `"main"`; not the whole `AnnotationDocument`, so this bundle has none of what only a
 * host of several pages calls), one `PageView` on the canvas and one surface binding for
 * the keys (none with `keyboard: false`). It sits next to the old class until stage 6b
 * swaps `createDoodl` onto it; until then it is internal (not on the package entry)
 * and reached by the parity suite and doodl-notes' e2e through a test switch.
 *
 * What it adds to `DoodlOptions`: `history: false` (the document keeps no history and
 * the undo keys are left to the page) and `selectionAdjustingTools`, with its getter and
 * setter (both join the public types at 6b). The rules that change with the swap are the
 * council's (n-uf/doodl#95) and are listed in `__tests__/facade-parity/RULED.md`:
 * events in one order (shapes, state, selection if it changed, history if it
 * changed), `stateChange` once per committed change (a drag's release included),
 * listeners isolated, undo by patches with the selection restored, host syncs that
 * keep the selection of surviving marks, an untracked add that makes no step.
 */

import { bindDocumentInput } from "./document/input-binder";
import { DocumentCore, reportListenerError } from "./document/document-core";
import type { DocShape, GestureEndReason, GestureInfo } from "./document/types";
import type { Doodl, DoodlEvents, DoodlOptions, PingOptions } from "./doodl";
import { readState, readStateJSON } from "./drivers/state-format";
import type { ActivationAnimationType } from "./effects/activation-animation";
import { PageView } from "./page-view";
import {
  enforceShapeBounds,
  filterPersistedShapes,
  getShapeBounds,
  type TextStyle,
} from "./shapes";
import { generateShapeId } from "./shapes/common/registry";
import type { TextHighlightShape } from "./shapes/text-highlight";
import { mergeWithExistingHighlights } from "./shapes/text-highlight";
import type {
  DrawingState,
  DrawShape,
  DrawTool,
  ShapeBehaviorPreset,
  ShapeStyle,
  ShapeUpdate,
} from "./types";
import {
  DEFAULT_SHAPE_STYLE,
  DRAWING_STATE_FORMAT,
  DRAWING_STATE_VERSION,
  SHAPE_VERSION,
} from "./types";
import type { CanvasDrawTool } from "./tools";
import type { BoundsPolicy } from "./types/bounds-policy";
import { isPersisted } from "./types/behavior";

/** The one page of the facade's document. */
const MAIN = "main";

/** The public members of `Doodl`: the facade has every one of them, with the same type. */
export type DoodlApi = { [K in keyof Doodl]: Doodl[K] };

export interface DoodlNextOptions extends DoodlOptions {
  /**
   * `false`: keep no undo history (a host with its own undo). Nothing is recorded,
   * `undo()` and `redo()` do nothing and return false (but `undo()` still takes back
   * the last point of an open polygon, and `historyChange` tells when one opens and
   * ends), and Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y are left to the page (not
   * prevented). Read once, at creation. Default: a history of 50 steps.
   */
  history?: false;
  /**
   * The drawing tools that adjust the selection: with one of these active, a press on the
   * selection's handles or on a selected, editable mark resizes or moves it, exactly as the
   * Select tool would, and the tool stays active. With any other drawing tool, a press
   * always draws, and the selection shows no handles. `[]`: every tool always draws.
   * Read-only: no effect.
   *
   * @default ["rect", "ellipse", "polygon", "text"]
   */
  selectionAdjustingTools?: readonly CanvasDrawTool[];
}

type EventName = keyof DoodlEvents;
type Listener = (arg: unknown) => void;

/** Say so when loading a saved state left shapes out (the old class's message). */
function warnDroppedShapes(dropped: number): void {
  if (dropped > 0) {
    console.warn(
      `[Doodl] ${dropped} invalid shape${dropped === 1 ? "" : "s"} dropped while loading the state`
    );
  }
}

function hasOwnPageId(shape: object): boolean {
  return Object.prototype.hasOwnProperty.call(shape, "pageId");
}

/** Where a mark keeps the `pageId` its host gave it (the document's own `pageId` is its page). */
const HOST_PAGE = "__hostPageId";
type HostPage = { [HOST_PAGE]?: unknown };

export class DoodlNext implements DoodlApi {
  private _doc: DocumentCore;
  private _view: PageView;
  private _unbindKeys: (() => void) | null;
  private _off: (() => void)[] = [];
  private _listeners = new Map<EventName, Set<Listener>>();
  private _mergeHighlights: boolean;
  /** A Select drag showed its working copies (`shapesChange` per move): a cancel puts them back. */
  private _dragShown = false;
  private _out: {
    base: readonly DocShape[];
    working: readonly DocShape[] | null;
    list: DrawShape[];
  } | null = null;

  constructor(canvas: HTMLCanvasElement, options: DoodlNextOptions = {}) {
    const readOnly = options.readOnly ?? false;
    this._mergeHighlights = options.mergeHighlights ?? true;
    const doc = new DocumentCore({
      tool: readOnly ? "select" : (options.initialTool ?? "select"),
      style: options.initialStyle ?? { ...DEFAULT_SHAPE_STYLE },
      textStyle: options.initialTextStyle,
      selectionAdjustingTools: options.selectionAdjustingTools,
      readOnly,
      history: options.history === false ? false : { maxEntries: 50 },
      // the old class never warned about ids; it drops nothing silently either
      warn: () => undefined,
    });
    this._doc = doc;
    this._view = new PageView(doc, MAIN, canvas, {
      scale: options.scale,
      minStrokePx: options.minStrokePx,
      textLayer: options.textLayer,
      backgroundColor: options.backgroundColor,
      performanceConfig: options.performanceConfig,
      selectionOptions: options.selectionOptions,
      mergeHighlights: options.mergeHighlights,
      clampInput: options.clampInput,
      boundsPolicy: options.boundsPolicy,
      touch: options.touch,
      enablePing: options.enablePing,
      defaultActivationAnimation: options.defaultActivationAnimation,
      // the page follows the canvas (size / scale), as the old bounds did
      syncPageSize: true,
      onBeforePress: options.onBeforePress,
      onDragPreview: () => {
        this._dragShown = true;
        this._emitShapes();
      },
    });

    // Opening a saved state validates and migrates it but never applies the bounds
    // policy; the option stays lenient (a missing `shapes` is an empty canvas). Only a
    // state from a newer doodl throws StateError.
    if (options.initialState) {
      const { state, dropped } = readState(options.initialState, { lenient: true });
      warnDroppedShapes(dropped);
      this._load(state.shapes);
    }

    this._off.push(
      doc.on("shapesChange", () => this._emitShapes()),
      doc.on("change", () => this._emitStateChange()),
      doc.on("selectionChange", (e) => this._emit("selectionChange", [...e.ids])),
      doc.on("historyChange", (h) =>
        this._emit("historyChange", { canUndo: h.canUndo, canRedo: h.canRedo })
      ),
      doc.on("toolChange", (tool) => this._emit("toolChange", tool)),
      doc.on("styleChange", (style) => this._emit("styleChange", style)),
      doc.on("textStyleChange", () => this._emit("textStyleChange", this.getTextStyle())),
      doc.on("gestureChange", (info, reason) => this._onGestureChange(info, reason))
    );

    // Keys: develop's surface rule on this canvas, with the key arbiter (the canvas's
    // press marks it). `keyboard: false` binds nothing at all.
    this._unbindKeys =
      options.keyboard === false
        ? null
        : bindDocumentInput(doc, null, { scope: "surface", surface: canvas });
  }

  /** A drag that showed its working copies and was cancelled: the shapes went back. */
  private _onGestureChange(info: GestureInfo | null, reason?: GestureEndReason): void {
    if (info) return;
    const shown = this._dragShown;
    this._dragShown = false;
    if (shown && reason === "cancel") {
      this._emitShapes();
      this._emitStateChange();
    }
  }

  // ===========================================================================
  // LIFECYCLE
  // ===========================================================================

  /** Destroy and clean up: listeners, keys, the view. */
  destroy(): void {
    this._listeners.clear();
    for (const off of this._off) off();
    this._off = [];
    this._unbindKeys?.();
    this._unbindKeys = null;
    this._view.destroy();
  }

  // ===========================================================================
  // SHAPES IN AND OUT
  // ===========================================================================

  /**
   * A host shape as the document stores it. The document tags every mark with its own
   * page; the host's `pageId` (a facade has one page, and loads ignore the field) rides
   * in the mark under `HOST_PAGE`, so it is saved, undone and redone with the mark, and
   * what goes out is what came in. A `pageId` of `undefined` is no `pageId`.
   */
  private _in(shape: DrawShape): DrawShape {
    if (!hasOwnPageId(shape)) return shape;
    const { pageId, ...bare } = shape;
    return (pageId === undefined ? bare : { ...bare, [HOST_PAGE]: pageId }) as DrawShape;
  }

  /** A document mark as the host sees it: the document's page tag out, the host's back. */
  private _toHost(shape: DocShape): DrawShape {
    const { pageId: _page, [HOST_PAGE]: hostPage, ...bare } = shape as DocShape & HostPage;
    return (hostPage === undefined ? bare : { ...bare, pageId: hostPage }) as DrawShape;
  }

  /** Canvas size in shape coordinates, for the bounds policy. */
  private _bounds(): { width: number; height: number } {
    return this._view.getPageSize();
  }

  /** The shape under the bounds policy, or null (with a warning) when rejected. */
  private _enforce(shape: DrawShape, rejected: string): DrawShape | null {
    const result = enforceShapeBounds(
      shape,
      this._bounds(),
      this._view.getBoundsPolicy(),
      this._view.getMeasureContext()
    );
    if (result.status === "rejected") {
      console.warn(`[Doodl] ${rejected}`, result.reason);
      return null;
    }
    return result.shape;
  }

  private _page(): readonly DocShape[] {
    return this._doc.getPageShapes(MAIN);
  }

  /**
   * Load a saved state's shapes: they replace the persisted shapes only, and the
   * temporary ones stay (a loaded shape wins over a temporary one with its id). One
   * host sync: no step, no bounds policy, the `pageId` a shape carries kept as given.
   */
  private _load(loaded: DrawShape[]): void {
    this._view.remeasureText();
    const ids = new Set(loaded.map((s) => s.id));
    const kept = this._page().filter((s) => !isPersisted(s.behavior) && !ids.has(s.id));
    this._doc.setPageShapes(MAIN, [...loaded.map((s) => this._in(s)), ...kept]);
  }

  /**
   * Get persisted shapes (default behavior for save/export)
   *
   * Returns only shapes with persisted: true behavior.
   * Use getAllShapes() to get all shapes including ephemeral ones.
   */
  getShapes(): DrawShape[] {
    return filterPersistedShapes(this.getAllShapes());
  }

  /**
   * Get all shapes including ephemeral (backdrop, transient, etc.)
   *
   * During a drag, the shapes as the drag shows them.
   */
  getAllShapes(): DrawShape[] {
    const base = this._page();
    const g = this._doc.gesture;
    const working = g && g.pageId === MAIN && g.shapes.length > 0 ? g.shapes : null;
    // While nothing changes the same objects come back, as the old class gave its own
    // (RULED.md, stage 6a): a host that edits one in place sees the edit in later reads.
    const cache = this._out;
    if (cache && cache.base === base && cache.working === working) return [...cache.list];
    let marks: readonly DocShape[] = base;
    if (working) {
      // a draw's new marks are a preview; only the marks it changes show
      const byId = new Map(working.map((s) => [s.id, s] as const));
      marks = base.map((s) => byId.get(s.id) ?? s);
    }
    const list = marks.map((s) => this._toHost(s));
    this._out = { base, working, list };
    return [...list];
  }

  /**
   * Set all shapes. Text widths are measured afresh. The selection of the shapes
   * that are still there stays; a list equal to what is there changes nothing.
   */
  setShapes(shapes: DrawShape[]): void {
    // Forget remembered text widths before the bounds policy measures them
    this._view.remeasureText();
    const held = shapes
      .map((shape) => this._enforce(shape, "setShapes - shape rejected:"))
      .filter((s): s is DrawShape => s !== null);
    this._doc.setPageShapes(MAIN, held.map((s) => this._in(s)));
  }

  /**
   * Set shapes with a specific behavior preset, replacing existing shapes of that behavior
   *
   * Useful for setting ephemeral shapes like search highlights without affecting user shapes.
   *
   * @param behaviorPreset - The behavior preset to match (e.g., "backdrop")
   * @param shapes - Shapes to set (will have behavior applied if not already set)
   */
  setShapesByBehavior(behaviorPreset: ShapeBehaviorPreset, shapes: DrawShape[]): void {
    const others = this._page().filter((s) => {
      const b = s.behavior;
      if (typeof b === "string") return b !== behaviorPreset;
      if (!b) return behaviorPreset !== "interactive";
      return true;
    });
    const added = shapes.map((s) => this._in({ ...s, behavior: s.behavior ?? behaviorPreset }));
    this._doc.setPageShapes(MAIN, [...others, ...added]);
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
   * Add a shape (one undo step; a shape that is not tracked makes none). With a text
   * layer, a non-empty text the shape carries is kept and an empty or missing one is
   * read from the layer.
   */
  addShape(shape: DrawShape): void {
    const held = this._enforce({ ...shape, id: shape.id || generateShapeId() }, "addShape rejected:");
    if (!held) return;
    let final = this._view.readShapeText(this._in(held));
    let merged: string[] = [];
    if (this._mergeHighlights && final.type === "text-highlight") {
      const existing = this._page().filter(
        (s): s is DocShape & TextHighlightShape => s.type === "text-highlight"
      );
      if (existing.length > 0) {
        const result = mergeWithExistingHighlights(final as TextHighlightShape, existing);
        final = result.shape as DrawShape;
        merged = result.mergedIds;
      }
    }
    const add = final;
    this._doc.transact(
      "Add",
      (tx) => {
        for (const id of merged) tx.remove(id, MAIN);
        tx.add(MAIN, add);
      },
      { origin: "host", bypassReadOnly: true }
    );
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
    // the marks without the document's page tag (the host's `pageId` stays in HOST_PAGE)
    const original = new Map(
      this._page().map((s) => {
        const { pageId: _p, ...bare } = s;
        return [s.id, bare as DrawShape] as const;
      })
    );
    const next = new Map<string, DrawShape>();
    const ctx = this._view.getMeasureContext();
    for (const { id, updates: patch } of updates) {
      const base = next.get(id) ?? original.get(id);
      if (!base) continue;
      let shape = { ...base, ...patch, id, type: base.type } as DrawShape;
      if (hasOwnPageId(patch)) {
        // a `pageId` in an update is the host's own field: it goes to HOST_PAGE, as on the
        // way in, and a new one is a change of the mark (a step, shapesChange, stateChange)
        const pageId = (patch as { pageId?: unknown }).pageId;
        const { pageId: _p, ...kept } = shape as DrawShape & HostPage;
        if (!Object.is((base as HostPage)[HOST_PAGE], pageId)) {
          const { [HOST_PAGE]: _was, ...rest } = kept;
          shape = (pageId === undefined ? rest : { ...rest, [HOST_PAGE]: pageId }) as DrawShape;
        } else {
          shape = kept as DrawShape;
        }
      }
      if (
        JSON.stringify(getShapeBounds(shape, ctx)) !== JSON.stringify(getShapeBounds(base, ctx))
      ) {
        const held = this._enforce(shape, "updateShapes rejected:");
        if (!held) continue;
        shape = held;
      }
      // Last, as drawing does: the text a geometric shape covers follows where it ended up
      shape = this._view.readShapeText(shape, base);
      next.set(id, shape);
    }
    const changed = [...next.values()].filter(
      (s) => JSON.stringify(s) !== JSON.stringify(original.get(s.id))
    );
    if (changed.length === 0) return;
    this._doc.transact(
      "Update",
      (tx) => {
        for (const s of changed) tx.update(s, MAIN);
      },
      { origin: "host", bypassReadOnly: true }
    );
  }

  /** Remove a shape */
  removeShape(id: string): void {
    this._doc.transact("Delete", (tx) => void tx.remove(id, MAIN), {
      origin: "host",
      bypassReadOnly: true,
    });
  }

  /** Clear all shapes */
  clearAll(): void {
    const ids = this._page().map((s) => s.id);
    this._doc.transact(
      "Clear",
      (tx) => {
        for (const id of ids) tx.remove(id, MAIN);
      },
      { origin: "host", bypassReadOnly: true }
    );
  }

  /** Delete selected shapes */
  deleteSelected(): void {
    if (this._doc.readOnly) return;
    this._doc.deleteSelected();
  }

  // ===========================================================================
  // UNDO / REDO
  // ===========================================================================

  /**
   * The button or finger is down: undo and redo wait for it, `canUndo()`/`canRedo()` say
   * so and `undo()`/`redo()` do nothing. That is a select press before it drags (no
   * gesture yet), and also a click on an open polygon: the document's gesture says an
   * open polygon can take back its last point, but the view refuses it while the click
   * is being placed (it would take back the very click under the press), so the answers
   * would disagree.
   */
  private _pressed(): boolean {
    return this._view.isPressed();
  }

  /** Check if undo is available (while a polygon is open: yes, its last point) */
  canUndo(): boolean {
    return !this._pressed() && this._doc.canUndo();
  }

  /** Check if redo is available (never while a press or a gesture runs) */
  canRedo(): boolean {
    return !this._pressed() && this._doc.canRedo();
  }

  /**
   * Undo last action. While a polygon is open, take back its last point instead (on
   * its first point the polygon is dropped): no step, redo left alone (owner,
   * 2026-12-07, "Remove the last point").
   */
  undo(): boolean {
    return !this._pressed() && this._doc.undo();
  }

  /** Redo last undone action */
  redo(): boolean {
    return !this._pressed() && this._doc.redo();
  }

  /** Clear history */
  clearHistory(): void {
    this._doc.clearHistory();
  }

  // ===========================================================================
  // SELECTION
  // ===========================================================================

  /** Get selected shape IDs */
  getSelectedIds(): string[] {
    return [...this._doc.getSelection().ids];
  }

  /** Select shapes by ID */
  select(ids: string[]): void {
    this._doc.select(ids, { origin: "host" });
  }

  /** Select all shapes */
  selectAll(): void {
    this._doc.selectAll({ pageId: MAIN, origin: "host" });
  }

  /** Deselect all shapes */
  deselectAll(): void {
    this._doc.clearSelection("host");
  }

  // ===========================================================================
  // PING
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
    this._view.ping(shapeId, options);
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
  // TOOL AND STYLE
  // ===========================================================================

  /** Get current tool */
  getTool(): DrawTool {
    return this._doc.tool;
  }

  /** Set current tool (readOnly keeps Select). A polygon under way is dropped. */
  setTool(tool: DrawTool): void {
    const next = this._doc.readOnly ? "select" : tool;
    if (next === this._doc.tool) return;
    // the old rule: a tool change drops a polygon under way (the document would finish it)
    this._view.cancel();
    this._doc.setTool(next);
  }

  /** The drawing tools that adjust the selection (the `selectionAdjustingTools` option): a copy. */
  getSelectionAdjustingTools(): readonly CanvasDrawTool[] {
    return [...this._doc.selectionAdjustingTools];
  }

  /**
   * Change which drawing tools adjust the selection, from the next press on; the handles
   * follow at once. It changes neither the active tool nor the selection, and fires nothing.
   * The list is copied, and anything in it but a `CanvasDrawTool` is left out.
   */
  setSelectionAdjustingTools(tools: readonly CanvasDrawTool[]): void {
    this._doc.setSelectionAdjustingTools(tools);
  }

  /** Get current style */
  getStyle(): ShapeStyle {
    return { ...this._doc.style };
  }

  /** Set current style */
  setStyle(style: Partial<ShapeStyle>): void {
    this._doc.setStyle({ ...this._doc.style, ...style });
  }

  /** Get the text style used for new text */
  getTextStyle(): TextStyle {
    return { ...this._doc.textStyle };
  }

  /**
   * Change the text style for new text (font family, size, weight, style,
   * alignment, colour, opacity). Like `setStyle`, it never touches shapes
   * that are already placed or selected: change those with `updateShape`.
   * Invalid values are ignored; `color: undefined` makes new text follow the
   * drawing fill again. Fires `textStyleChange` when the style changed.
   */
  setTextStyle(style: Partial<TextStyle>): void {
    this._doc.setTextStyle(style);
  }

  /**
   * Re-measure every text shape and redraw (after a web font loaded). It changes no
   * shape and adds no undo entry.
   */
  remeasureText(): void {
    this._view.remeasureText();
  }

  // ===========================================================================
  // STATE
  // ===========================================================================

  /** Get the drawing as a `doodl.state` document (persisted shapes only). */
  getState(): DrawingState {
    const now = new Date().toISOString();
    return {
      format: DRAWING_STATE_FORMAT,
      version: DRAWING_STATE_VERSION,
      shapeVersion: SHAPE_VERSION,
      shapes: this.getShapes(),
      metadata: { createdAt: now, modifiedAt: now },
    };
  }

  /**
   * Set full drawing state, read like `importJSON` (converted, invalid shapes
   * dropped, a newer file throws `StateError`; no bounds policy). Temporary
   * (non-persisted) shapes already on the canvas stay.
   */
  setState(state: DrawingState): void {
    const { state: read, dropped } = readState(state);
    warnDroppedShapes(dropped);
    this._load(read.shapes);
  }

  /** Export state as JSON string (a `doodl.state` document, persisted shapes only) */
  exportJSON(): string {
    return JSON.stringify(this.getState(), null, 2);
  }

  /**
   * Import state from a JSON string (see `Doodl.importJSON`).
   *
   * @returns `version`, the version the file was written in, and `dropped`, how
   * many invalid shapes were left out
   * @throws StateError for text that is not JSON or not a drawing, and for a
   * file made by a newer doodl
   */
  importJSON(json: string): { version: number; dropped: number } {
    const { state, version, dropped } = readStateJSON(json);
    warnDroppedShapes(dropped);
    this._load(state.shapes);
    return { version, dropped };
  }

  // ===========================================================================
  // OPTIONS
  // ===========================================================================

  /** Set scale factor */
  setScale(scale: number): void {
    this._view.setScale(scale);
  }

  /** Change the cap on the device pixel ratio the canvas buffer is sized by */
  setMaxDevicePixelRatio(ratio: number | undefined): void {
    this._view.setMaxDevicePixelRatio(ratio);
  }

  /** Change the thinnest a stroke is drawn, in CSS pixels (display only) */
  setMinStrokePx(px: number | undefined): void {
    this._view.setMinStrokePx(px);
  }

  /** Set canvas dimensions (logical CSS pixels) */
  setDimensions(width: number, height: number): void {
    this._view.setDimensions(width, height);
  }

  /** Get canvas dimensions (logical CSS pixels) */
  getDimensions(): { width: number; height: number } {
    return this._view.getDimensions();
  }

  /** Set background color */
  setBackgroundColor(color: string): void {
    this._view.setBackgroundColor(color);
  }

  /** Selection-only mode: keep pointer selection, block draw/edit/drag/resize. */
  setReadOnly(readOnly: boolean): void {
    const doc = this._doc;
    if (doc.readOnly === readOnly) return;
    this._view.cancel();
    doc.setReadOnly(readOnly);
    if (readOnly && doc.tool !== "select") doc.setTool("select");
  }

  /** Whether selection-only (readOnly) mode is active */
  isReadOnly(): boolean {
    return this._doc.readOnly;
  }

  /** Force re-render */
  render(): void {
    this._view.render();
  }

  /** Enable/disable mouse input clamping to canvas bounds */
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
  // TEXT LAYER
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
    let set = this._listeners.get(event);
    if (!set) {
      set = new Set();
      this._listeners.set(event, set);
    }
    set.add(callback as Listener);
  }

  /** Unsubscribe from an event */
  off<T extends EventName>(event: T, callback: DoodlEvents[T]): void {
    this._listeners.get(event)?.delete(callback as Listener);
  }

  /**
   * Each listener on its own: one that throws stops no other listener and no later
   * event, and its error is reported asynchronously (as the document's).
   */
  private _emit<T extends EventName>(event: T, data: Parameters<DoodlEvents[T]>[0]): void {
    const set = this._listeners.get(event);
    if (!set || set.size === 0) return;
    for (const fn of [...set]) {
      if (!set.has(fn)) continue;
      try {
        fn(data);
      } catch (error) {
        reportListenerError(error);
      }
    }
  }

  private _emitStateChange(): void {
    if (this._listeners.get("stateChange")?.size) this._emit("stateChange", this.getState());
  }

  /** `shapesChange`, with the list built only when someone listens (it fires on every drag move). */
  private _emitShapes(): void {
    if (this._listeners.get("shapesChange")?.size) this._emit("shapesChange", this.getAllShapes());
  }
}

/** Create the facade on the document (stage 6a: reached through a test switch only). */
export function createDoodlNext(
  canvas: HTMLCanvasElement,
  options?: DoodlNextOptions
): DoodlNext {
  return new DoodlNext(canvas, options);
}
