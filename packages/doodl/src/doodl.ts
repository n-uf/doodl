/**
 * Doodl - Vanilla canvas drawing and annotation library
 *
 * `createDoodl` and the `Doodl` class: one canvas, its shapes, tools, keys, history and
 * events. Works with any framework or none.
 *
 * `Doodl` is a facade. It runs on one `DocumentCore` (one page, `"main"`; not the whole
 * `AnnotationDocument`, so this bundle has none of what only a host of several pages
 * calls), one `PageView` on the canvas and one surface binding for the keys (none with
 * `keyboard: false`). It keeps no shapes, selection or history of its own. The rules it
 * follows are the council's (n-uf/doodl#95), listed in
 * `__tests__/facade-parity/RULED.md`: events in one order (shapes, state, selection if it
 * changed, history if it changed), `stateChange` once per committed change (a drag's
 * release included), listeners isolated, undo by patches with the selection restored,
 * host syncs that keep the selection of surviving marks, an untracked add that makes no
 * step.
 *
 * `Doodl` is `DoodlBase` with every part (`parts.ts`) and the reader of saved drawings;
 * `createCoreDoodl` (`core-doodl.ts`) makes a `DoodlBase` with the parts a host picks.
 * One engine, built one way.
 */

import { DocumentCore, reportListenerError } from "./document/document-core";
import type { DocShape, GestureEndReason, GestureInfo } from "./document/types";
import type { SelectionDriverOptions } from "./drivers/selection-driver";
import {
  makeEnvelope,
  readState,
  readStateJSON,
  type ReadStateResult,
} from "./drivers/state-format";
import type { ActivationAnimationType } from "./effects/activation-animation";
import type { CoreDoodl, NotInCore } from "./core-doodl";
import { PageView } from "./page-view";
import {
  keyboardInput,
  textHighlighter,
  touchInput,
  type DoodlPart,
  type EngineParts,
} from "./parts";
import {
  enforceShapeBounds,
  filterPersistedShapes,
  getShapeBounds,
  type TextStyle,
} from "./shapes";
import { generateShapeId } from "./shapes/common/registry";
import type { TextHighlightShape } from "./shapes/text-highlight";
import type { CanvasDrawTool, ToolCursors } from "./tools";
import type {
  DoodlPerformanceConfig,
  DrawingState,
  DrawShape,
  DrawTool,
  Point,
  ShapeBehaviorPreset,
  ShapeStyle,
  ShapeUpdate,
} from "./types";
import { DEFAULT_SHAPE_STYLE } from "./types";
import type { BoundsPolicy } from "./types/bounds-policy";
import { isPersisted } from "./types/behavior";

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

/** The one page of the facade's document. */
const MAIN = "main";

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
   * Your own cursors for the tools: CSS `cursor` values by tool, `{ rect: "crosshair" }`, and a
   * tool left out keeps doodl's (`TOOL_CONFIGS[tool].cursor`, in the colour in use). `false`: the
   * browser's own for every tool (the arrow, the crosshair, the text cursor), for example on a page
   * whose Content-Security-Policy allows no `data:` images. The cursors that say what a press
   * would do (`move`, `grabbing`, the resize cursors) stay. Read once, at creation.
   */
  cursors?: ToolCursors;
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

/**
 * The events of one change fire after it is made and recorded, in this order:
 * `shapesChange`, `stateChange`, `selectionChange` (if the selected ids changed),
 * `historyChange` (if the history changed). Inside any handler the instance already shows
 * the new state. A listener that throws stops no other one; its error is reported
 * asynchronously.
 */
export interface DoodlEvents {
  /** Fired when shapes change (during a drag: on every move) */
  shapesChange: (shapes: DrawShape[]) => void;
  /** Fired when the ordered list of selected ids changes */
  selectionChange: (selectedIds: string[]) => void;
  /** Fired when tool changes */
  toolChange: (tool: DrawTool) => void;
  /** Fired when style changes */
  styleChange: (style: ShapeStyle) => void;
  /** Fired when the text style for new text changes (`setTextStyle`) */
  textStyleChange: (style: TextStyle) => void;
  /** Fired once per finished change of the shapes (a drag: at its release) */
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
type Listener = (arg: unknown) => void;

/** Load a saved drawing that was read, and say so when it left shapes out (`importJSON` reports it too). */
function openDrawing(doodl: DoodlBase, { state, dropped }: ReadStateResult): void {
  if (dropped > 0) {
    console.warn(
      `[Doodl] ${dropped} invalid shape${dropped === 1 ? "" : "s"} dropped while loading the state`
    );
  }
  doodl["loadShapes"](state.shapes);
}

function hasOwnPageId(shape: object): boolean {
  return Object.prototype.hasOwnProperty.call(shape, "pageId");
}

/** The shape with one key renamed in its place, so a saved file keeps the order of its fields. */
function renameKey(shape: object, from: string, to: string): DrawShape {
  return Object.fromEntries(
    Object.entries(shape).map(([key, value]) => [key === from ? to : key, value])
  ) as unknown as DrawShape;
}

/** Where a mark keeps the `pageId` its host gave it (the document's own `pageId` is its page). */
const HOST_PAGE = "__hostPageId";
type HostPage = { [HOST_PAGE]?: unknown };

/**
 * The doodl without its parts and without the reader of saved drawings: what `createCoreDoodl`
 * makes, and what `Doodl` adds both to. It imports none of their code as a value.
 * Internal: hosts see `CoreDoodl`.
 */
export class DoodlBase {
  private _doc: DocumentCore;
  private _view: PageView;
  private _unbindKeys: (() => void) | null;
  private _off: (() => void)[] = [];
  private _listeners = new Map<EventName, Set<Listener>>();
  /** A Select drag showed its working copies (`shapesChange` per move): a cancel puts them back. */
  private _dragShown = false;
  /** What a document mark went out as, so an unchanged mark stays the same object */
  private _hosts = new WeakMap<DocShape, DrawShape>();

  constructor(
    canvas: HTMLCanvasElement,
    options: Omit<DoodlOptions, NotInCore>,
    list: readonly DoodlPart[]
  ) {
    const parts: EngineParts = Object.assign({}, ...list);
    const readOnly = options.readOnly ?? false;
    const doc = new DocumentCore({
      tool: readOnly ? "select" : (options.initialTool ?? "select"),
      style: options.initialStyle ?? { ...DEFAULT_SHAPE_STYLE },
      textStyle: options.initialTextStyle,
      selectionAdjustingTools: options.selectionAdjustingTools,
      readOnly,
      history: options.history === false ? false : { maxEntries: 50 },
    });
    this._doc = doc;
    this._view = new PageView(
      doc,
      MAIN,
      canvas,
      {
        scale: options.scale,
        minStrokePx: options.minStrokePx,
        textLayer: options.textLayer,
        backgroundColor: options.backgroundColor,
        performanceConfig: options.performanceConfig,
        clampInput: options.clampInput,
        boundsPolicy: options.boundsPolicy,
        cursors: options.cursors,
        enablePing: options.enablePing,
        defaultActivationAnimation: options.defaultActivationAnimation,
        // the page follows the canvas (size / scale)
        syncPageSize: true,
        onBeforePress: options.onBeforePress,
        onDragPreview: () => {
          this._dragShown = true;
          this._emitShapes();
        },
      },
      parts
    );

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

    // Keys: the surface rule on this canvas, with the key arbiter (a press on the canvas
    // marks it). Without the keyboard part nothing is bound at all.
    this._unbindKeys = parts.keyboardInput?.(doc, canvas) ?? null;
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
   * what goes out is what came in. A `pageId` of `undefined` is no `pageId`. Tagged here,
   * the mark is stored as this very object, so until it changes the host gets its own
   * object back (a host can tell the marks it stored from the ones a user changed).
   */
  private _in(shape: DrawShape): DrawShape {
    const mark = {
      ...(shape.pageId === undefined ? shape : renameKey(shape, "pageId", HOST_PAGE)),
      pageId: MAIN,
    } as DocShape;
    this._hosts.set(mark, shape);
    return mark;
  }

  /**
   * A document mark as the host sees it: the document's page tag out, the host's back.
   * The document replaces a mark's object when the mark changes, so a mark that did not
   * change goes out as the same object each time, whatever else changed: a host can
   * compare shapes by identity (a memoized list), and a text's remembered width stays.
   */
  private _toHost(shape: DocShape): DrawShape {
    let host = this._hosts.get(shape);
    if (!host) {
      const { pageId: _page, ...mark } = shape as DocShape & HostPage;
      const { [HOST_PAGE]: hostPage, ...bare } = mark;
      host = hostPage === undefined ? (bare as DrawShape) : renameKey(mark, HOST_PAGE, "pageId");
      this._hosts.set(shape, host);
    }
    return host;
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
   * Replace all marks: one host sync, no step. Nothing is lost to a shared id (26.11.1
   * could save two shapes with one): the first mark keeps it and each later one gets
   * `<id>-2`, `<id>-3`, ..., past any id of the list. The same list gives the same ids,
   * so syncing it again changes nothing, and says nothing.
   */
  private _sync(marks: DrawShape[]): void {
    const taken = new Set(marks.map((s) => s.id));
    const renamed = marks.length - taken.size;
    const last = new Map<string, number>();
    const list = !renamed
      ? marks
      : marks.map((s) => {
          let n = (last.get(s.id) ?? 0) + 1;
          while (n > 1 && taken.has(`${s.id}-${n}`)) n++;
          last.set(s.id, n);
          return n > 1 ? { ...s, id: `${s.id}-${n}` } : s;
        });
    if (this._doc.setPageShapes(MAIN, list) && renamed) {
      console.warn(`[Doodl] new ids for ${renamed} shape(s) that shared the id of another`);
    }
  }

  /**
   * Load a saved state's shapes: they replace the persisted shapes only, and the
   * temporary ones stay (a loaded shape wins over a temporary one with its id). One
   * host sync: no step, no bounds policy, the `pageId` a shape carries kept as given.
   * Only `openDrawing` calls it: a host opens a drawing with `importJSONInto`. It is called by a
   * string, so its name has no underscore: a build that shortens the `_names` leaves strings alone.
   */
  private loadShapes(loaded: DrawShape[]): void {
    this._view.remeasureText();
    const ids = new Set(loaded.map((s) => s.id));
    const kept = this._page().filter((s) => !isPersisted(s.behavior) && !ids.has(s.id));
    this._sync([...loaded.map((s) => this._in(s)), ...kept]);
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
   * Use this for full state access. For save/export, use getShapes().
   * During a drag, the shapes as the drag shows them.
   */
  getAllShapes(): DrawShape[] {
    // a draw's new marks are a preview; only the marks a gesture changes show
    const working = new Map(this._doc.gesture?.shapes.map((s) => [s.id, s] as const));
    return this._page().map((s) => this._toHost(working.get(s.id) ?? s));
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
    this._sync(held.map((s) => this._in(s)));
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
    this._sync([...others, ...added]);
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
    const read = this._view.readShapeText(this._in(held));
    const { shape: added, mergedIds } =
      read.type === "text-highlight"
        ? this._view.mergeHighlight(read as TextHighlightShape)
        : { shape: read, mergedIds: [] };
    this._doc.transact(
      "Add",
      (tx) => {
        for (const id of mergedIds) tx.remove(id, MAIN);
        tx.add(MAIN, added);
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
    const original = new Map<string, DrawShape>(this._page().map((s) => [s.id, s]));
    const next = new Map<string, DrawShape>();
    const ctx = this._view.getMeasureContext();
    for (const { id, updates: patch } of updates) {
      const base = next.get(id) ?? original.get(id);
      if (!base) continue;
      // a `pageId` in an update is the host's own field: it goes to HOST_PAGE, as on the
      // way in (`undefined` there is no `pageId`), and a new one is a change of the mark (a
      // step, shapesChange, stateChange)
      const { pageId, ...fields } = patch;
      const hostPage = hasOwnPageId(patch) ? { [HOST_PAGE]: pageId } : {};
      let shape = { ...base, ...fields, ...hostPage, id, type: base.type } as DrawShape;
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
    // (a transaction that changes nothing is no step and fires nothing)
    this._doc.transact(
      "Update",
      (tx) => {
        for (const [id, s] of next) {
          if (JSON.stringify(s) !== JSON.stringify(original.get(id))) tx.update(s, MAIN);
        }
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
   * Undo the last action: its own changes go back and the selection from before it comes
   * back; changes the host made outside the history since then stay. While a polygon is
   * open, undo takes back its last point instead (on its first point the polygon is
   * dropped): no step, and redo is left alone.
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
    // a tool change drops a polygon under way (the document would finish it)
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
   *
   * The library loads no fonts: the page brings a web font (`@font-face`,
   * `document.fonts`). Text already placed with it is measured and drawn again
   * when it has loaded.
   */
  setTextStyle(style: Partial<TextStyle>): void {
    this._doc.setTextStyle(style);
  }

  /**
   * Re-measure every text shape and redraw. Text extents are computed from
   * the canvas, not stored, so this only drops cached widths. A font that
   * finishes loading does it by itself; call it after adding a `FontFace`
   * that was loaded before, which the browser announces to no one. It changes
   * no shape and adds no undo entry.
   */
  remeasureText(): void {
    this._view.remeasureText();
  }

  // ===========================================================================
  // STATE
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
    return makeEnvelope(this.getShapes(), { createdAt: now, modifiedAt: now });
  }

  /** Export state as JSON string (a `doodl.state` document, persisted shapes only) */
  exportJSON(): string {
    return JSON.stringify(this.getState(), null, 2);
  }

  // ===========================================================================
  // OPTIONS
  // ===========================================================================

  /** Set scale factor */
  setScale(scale: number): void {
    this._view.setScale(scale);
  }

  /**
   * Change the cap on the device pixel ratio the canvas buffer is sized by (the
   * `performanceConfig.rendering.maxDevicePixelRatio` option; `undefined` or a
   * value that is not a positive finite number: no cap). The buffer is resized
   * and everything is redrawn at once; the shapes, the selection and the
   * history are untouched, and so are the CSS size and pointer input.
   */
  setMaxDevicePixelRatio(ratio: number | undefined): void {
    this._view.setMaxDevicePixelRatio(ratio);
  }

  /**
   * Change the thinnest a stroke is drawn, in CSS pixels (the `minStrokePx`
   * option; `undefined`, 0 or a value that is not a positive finite number: no
   * floor). Display only: stored widths are not changed. The marks are redrawn
   * and hit tests use the new width.
   */
  setMinStrokePx(px: number | undefined): void {
    this._view.setMinStrokePx(px);
  }

  /**
   * Set canvas dimensions (logical CSS pixels). The canvas buffer is sized at
   * the device's pixel ratio when high-DPI mode is enabled.
   */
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

  /**
   * Repaint all of the canvas at the next frame. Call it after clearing the canvas yourself,
   * and for a custom shape (`registerShape`) that paints text of its own when a web font it
   * uses has loaded: the instance repaints the built-in text shapes by itself then, and
   * nothing else. For example `document.fonts.addEventListener("loadingdone", () => doodl.render())`.
   */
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

export class Doodl extends DoodlBase {
  constructor(canvas: HTMLCanvasElement, options: DoodlOptions = {}) {
    super(canvas, options, [
      ...(options.keyboard === false ? [] : [keyboardInput()]),
      ...(options.touch === false ? [] : [touchInput()]),
      textHighlighter(options),
    ]);

    // Opening a saved state validates and migrates it but never applies the bounds
    // policy; the option stays lenient (a missing `shapes` is an empty canvas). Only a
    // state from a newer doodl throws StateError.
    if (options.initialState) {
      openDrawing(this, readState(options.initialState, { lenient: true }));
    }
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
    openDrawing(this, readState(state));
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
    return importJSONInto(this, json);
  }
}

/**
 * Open a saved drawing in a doodl made with `createCoreDoodl`, which has no `importJSON` of its
 * own: it does exactly what `doodl.importJSON(json)` does on a complete one. Only a host that
 * calls it carries the code that reads and converts saved drawings.
 *
 * ```ts
 * const text = doodl.exportJSON();
 * // later
 * importJSONInto(doodl, text);
 * ```
 *
 * @returns `version`, the version the file was written in, and `dropped`, how
 * many invalid shapes were left out
 * @throws StateError for text that is not JSON or not a drawing, and for a
 * file made by a newer doodl ("made by a newer doodl")
 */
export function importJSONInto(
  doodl: CoreDoodl,
  json: string
): { version: number; dropped: number } {
  const read = readStateJSON(json);
  openDrawing(doodl as DoodlBase, read);
  return { version: read.version, dropped: read.dropped };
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
