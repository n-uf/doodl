/**
 * PageView: one page of a document, drawn on one canvas.
 *
 * The view renders its page's marks (with the gesture's working copies on
 * top while this page owns the gesture), keeps a spatial index for hit tests,
 * turns pointer input into page units, and runs the drawing and select
 * controllers. Everything a person thinks of as the document's state lives in
 * the document: marks, selection, tool, style, readOnly, the gesture lock and
 * history. A view can be created and destroyed freely (zoom, virtualisation,
 * canvas pooling) without touching any of it.
 *
 * A gesture commits once, as one transaction, on pointer-up (or when a
 * polygon closes); text under the committed marks is read then, never on each
 * pointer move.
 *
 * Input and display are develop's, not the page-aware line's (engine stage 4):
 * - the mouse comes through mouse events (canvas `mousedown`, window `mouseup`)
 *   and touch and pen through pointer events, only with the `touch` option on
 *   (the default); `touch: false` attaches no pointer listener and sets no
 *   `touch-action` (`MouseDriver` and `TouchInput`, stage 1);
 * - the scale, size, DPR cap, `minStrokePx` and hit tolerance live in one `View`
 *   shared with the render driver and the mouse driver; hit areas are constant
 *   in CSS pixels;
 * - text read at a commit follows the union rule: a non-empty text given by the
 *   host is kept, otherwise it is read from the layer.
 *
 * Views listen to no keys (the binding does). Internal: not exported from the
 * package; `createDoodl` runs on one of these.
 */

import {
  defaultColorForAnimation,
  defaultDurationForAnimation,
  type ActivationAnimationType,
} from "./effects/activation-animation";
import { deepEqual } from "./document/document-history";
import type { DocumentCore } from "./document/document-core";
import {
  toPageId,
  type DocShape,
  type DocumentGesture,
  type DocumentPingOptions,
  type GestureEndReason,
  type GestureInfo,
  type PageId,
  type PageIdInput,
  type PageSize,
} from "./document/types";
import { MouseDriver } from "./drivers/mouse-driver";
import { RenderDriver, type PingEffect } from "./drivers/render-driver";
import { SelectionDriver, type SelectionDriverOptions } from "./drivers/selection-driver";
import { touchActionFor } from "./drivers/touch-input";
import { SpatialIndex } from "./drivers/utils";
import {
  createHighlightController,
  createTextController,
  createTextHighlightController,
  EllipseController,
  enforceShapeBounds,
  extractShapeText,
  filterSelectableShapes,
  FreehandController,
  getShapeBounds,
  isPointInShape,
  PolygonController,
  RectController,
  SelectController,
  shapeWantsCapturedText,
  type ShapeEditState,
  type TextStyle,
} from "./shapes";
import type {
  ControllerAction,
  ControllerContext,
  DrawingController,
} from "./shapes/common/controllers";
import { drawnStrokeWidth, isShapeEditable, renderSelectionFrame } from "./shapes/common/dispatch";
import { generateShapeId } from "./shapes/common/registry";
import { mergeBounds } from "./shapes/common/utils/geometry";
import { extractWordsFromBounds } from "./shapes/common/utils/text-intersection";
import { getHandleCursor, type HandlePosition } from "./shapes/select/selection-ui";
import { isVertexEditable } from "./shapes/select/vertex-edit";
import {
  createTextHighlightShape,
  DEFAULT_TEXT_HIGHLIGHT_STYLE,
  mergeWithExistingHighlights,
  subtractFromExistingHighlights,
  type TextHighlightShape,
} from "./shapes/text-highlight";
import type {
  Bounds,
  DoodlPerformanceConfig,
  DrawModifiers,
  DrawShape,
  DrawTool,
  Point,
  ShapeStyle,
} from "./types";
import { createPerformanceConfig, TOOL_CONFIGS } from "./types";
import type { BoundsPolicy } from "./types/bounds-policy";
import { createView, hitToleranceUnits, toMinStrokePx, type View } from "./view";

// =============================================================================
// OPTIONS
// =============================================================================

export interface PageViewOptions {
  /** Canvas CSS pixels per page unit (default 1). */
  scale?: number;
  /**
   * The thinnest a stroke is drawn, in CSS pixels (default 0: no floor). Display
   * and hit tests only: stored widths are not touched.
   */
  minStrokePx?: number;
  /** The page's text layer: text-highlight tools and text capture on commit. */
  textLayer?: HTMLElement | null;
  /** Canvas background (default "transparent"). */
  backgroundColor?: string;
  /** Rendering quality (DPR handling and its cap, smoothing, pixel snapping, GPU context). */
  performanceConfig?: DoodlPerformanceConfig;
  /** Text selection driver options (text-highlight tools). */
  selectionOptions?: Omit<SelectionDriverOptions, "scale" | "touch">;
  /** Merge a new text highlight with the ones it overlaps (default true). */
  mergeHighlights?: boolean;
  /** Clamp pointer input to the page (default true). */
  clampInput?: boolean;
  /** Marks that leave the page: "constrain" (default), "reject" or "allow". */
  boundsPolicy?: BoundsPolicy;
  /**
   * Touch and pen (default true), through pointer events (the primary pointer
   * only). `false` attaches no pointer listener and sets no `touch-action`,
   * on the canvas or on the text layer.
   */
  touch?: boolean;
  /**
   * Inline text tool hook: asked for the text of a new text mark when the Text
   * tool is pressed at a point (page units). A string places it, `null` or an
   * empty string places nothing. Not given: the browser's `prompt`. The style of
   * new text is the document's text style.
   */
  getText?: (position: Point) => string | null;
  /** Play `ping` animations (default true). */
  enablePing?: boolean;
  /** Animation when a ping names none (default "ping"). */
  defaultActivationAnimation?: ActivationAnimationType;
  /**
   * Keep the document's page size equal to the canvas CSS size / scale.
   * Default: true when the document has no size for the page yet, false when
   * the host defined it (the host's page size wins).
   */
  syncPageSize?: boolean;
  /**
   * Called at every primary press on the canvas, before the view reads it (see
   * `DoodlOptions.onBeforePress`): what it changes is what the press sees. A
   * throw in it is reported and drops that press. Under a root binding
   * (`bindDocumentInput` with `scope: "root"`) the binder has already moved the
   * focus to the root, in the capture phase, when the hook runs: its
   * `preventDefault()` cannot keep the focus. A host that needs that marks the
   * part with `outside` or presses on an interactive element.
   */
  onBeforePress?: (event: MouseEvent, point: Point) => void;
  /**
   * Called on each pointer move of a Select drag (a move, a resize, a vertex
   * drag) once the gesture's working copies show the move. The `Doodl` facade
   * fires `shapesChange` from it, as `createDoodl` always has.
   *
   * @internal
   */
  onDragPreview?: () => void;
}

// =============================================================================
// REGISTRY (for the input binder)
// =============================================================================

const VIEWS = new WeakMap<DocumentCore, Set<PageView>>();

/** Page views currently attached to a document (internal: the input binder uses it). */
export function getPageViews(doc: DocumentCore): PageView[] {
  return [...(VIEWS.get(doc) ?? [])];
}

// =============================================================================
// HELPERS
// =============================================================================

const TEXT_SELECTION_TOOLS: ReadonlySet<DrawTool> = new Set([
  "text-highlight",
  "text-unhighlight",
]);

/** Whether the layer holds any text at all (an unrendered layer holds none). */
function layerHasText(layer: HTMLElement): boolean {
  return (layer.textContent ?? "").trim().length > 0;
}

/** Same shape apart from its text fields (text did not need re-reading). */
function sameGeometry(a: DrawShape, b: DrawShape): boolean {
  const { text: _ta, textStale: _sa, ...ra } = a as DrawShape & { textStale?: boolean };
  const { text: _tb, textStale: _sb, ...rb } = b as DrawShape & { textStale?: boolean };
  return deepEqual(ra, rb);
}

/**
 * The select controller that can begin a new drag where a settled one left off
 * (engine ruling 16 item 2). Kept here, not on `SelectController`, so the
 * `createDoodl` bundle does not carry it before the swap.
 */
class ResumableSelectController extends SelectController {
  /**
   * A press, as `SelectController` reads it, plus what it landed on (`selectionClick`:
   * the mark under the pointer, or null for bare paper) when it engaged no handle and no
   * vertex, so the view applies the document's selection rules. Here, not in
   * `SelectController`, so the `createDoodl` bundle does not carry it.
   */
  override onStart(
    point: Point,
    style: ShapeStyle,
    modifiers: DrawModifiers,
    context: ControllerContext<DrawShape>
  ): ControllerAction<DrawShape> {
    const action = super.onStart(point, style, modifiers, context);
    const s = this._state;
    // a vertex (priority 0) or a resize handle (priority 1) took the press
    if (s.mode === "vertex-editing" || s.transform?.type === "scale") return action;
    return { ...action, selectionClick: { id: context.findShapeAtPoint(point)?.id ?? null } };
  }

  /**
   * Begin a new drag of the same kind from `point`, on the marks as `context`
   * holds them now. A move or a resize goes on with the same dragged marks (same
   * handle), all of which must still exist; a vertex drag goes on with the same
   * vertex. The new drag starts at `point`, so nothing jumps: the marks stay
   * where the sync left them until the pointer moves on. A drag ends (false, and
   * the controller is idle again) when any of its marks is gone (ruling 16 item
   * 2: the dragged mark is gone, the drag ends there), or its vertex is. A mark
   * that is still there but can no longer be edited is skipped.
   */
  resumeDrag(point: Point, context: ControllerContext<DrawShape>): boolean {
    this._context = context;
    const { mode, transform, vertexEdit } = this._state;

    if (mode === "transforming" && transform) {
      const originals = new Map<string, DrawShape>();
      const bounds: Bounds[] = [];
      for (const id of transform.originalShapes.keys()) {
        const shape = context.getShape(id);
        if (!shape) {
          this._resetTransform();
          return false;
        }
        if (isShapeEditable(shape)) {
          originals.set(id, { ...shape });
          bounds.push(getShapeBounds(shape, context.ctx));
        }
      }
      if (bounds.length === 0) {
        this._resetTransform();
        return false;
      }
      this._state = {
        mode: "transforming",
        transform: {
          ...transform,
          startPoint: { ...point },
          originalBounds: mergeBounds(bounds) ?? transform.originalBounds,
          originalShapes: originals,
          moved: false,
          ctx: context.ctx,
        },
        workingShapes: new Map(originals),
        vertexEdit: null,
      };
      return true;
    }

    if (mode === "vertex-editing" && vertexEdit && vertexEdit.draggingVertexIndex !== null) {
      const shape = context.getShape(vertexEdit.shapeId);
      if (!shape) {
        // the host removed the polygon: vertex editing has nothing to edit (no dangling id)
        this.reset();
        return false;
      }
      if (
        isVertexEditable(shape) &&
        vertexEdit.draggingVertexIndex < shape.points.length
      ) {
        this._state.vertexEdit = {
          ...vertexEdit,
          originalPoints: shape.points.map((p) => ({ ...p })),
          dragStartPoint: { ...point },
        };
        this._state.workingShapes = new Map([[shape.id, { ...shape }]]);
        return true;
      }
      this._state.vertexEdit = {
        ...vertexEdit,
        draggingVertexIndex: null,
        originalPoints: null,
        dragStartPoint: null,
      };
      this._state.workingShapes.clear();
    }
    return false;
  }
}

/**
 * The polygon controller that can go back to an earlier click (a touch the
 * browser cancels during an open polygon drops only its own vertex). Kept here,
 * like `ResumableSelectController`, so the `createDoodl` bundle does not carry it.
 */
class PagePolygonController extends PolygonController {
  /** The clicks it holds (0 when no polygon is under way). */
  get clicks(): number {
    return this._isDrawing ? this._points.length : 0;
  }

  /**
   * A click, as `PolygonController` reads it, after the cursor moved to it. The base class
   * moves the cursor only through the pointer's moves, and closing near the first vertex
   * (`onEnd`) reads the cursor: a touch sends no move before its press, so a tap never
   * moved it off the first click and the polygon closed on its third tap, wherever it
   * landed. Here, not in `PolygonController`, so the `createDoodl` bundle does not carry it
   * (it has 15 B of budget until the swap).
   */
  override onStart(
    point: Point,
    style: ShapeStyle,
    modifiers: DrawModifiers,
    context: ControllerContext<DrawShape>
  ): ControllerAction<DrawShape> {
    this._currentPoint = { ...point };
    return super.onStart(point, style, modifiers, context);
  }

  /**
   * The latest press was a finger's or pen's (set by the view at each press, and cleared by a
   * hover): the cursor is then the tap's own click, not a pointer resting there, however far
   * the finger slid during the tap or however many undos follow. Moves do not change it.
   */
  tapCursor = false;

  /**
   * Keep only the first `count` clicks (at least one) and return the preview of
   * what is left. The cursor stays where it was (the pointer's own, for an undo with
   * the mouse resting), unless `cursorAtLast` or the latest press was a touch: a
   * cancelled or undone touch's cursor is its own dropped click, so it goes back to the
   * last click that is kept.
   */
  keepClicks(count: number, cursorAtLast = false): ControllerAction<DrawShape> {
    this._points.length = Math.min(Math.max(count, 1), this._points.length);
    if (cursorAtLast || this.tapCursor) this._currentPoint = null;
    const cursor = this._currentPoint ?? this._points[this._points.length - 1]!;
    return this.onMove(cursor, { shift: false, ctrl: false, alt: false });
  }
}

// =============================================================================
// PAGE VIEW
// =============================================================================

export class PageView {
  readonly document: DocumentCore;
  readonly pageId: PageId;
  readonly canvas: HTMLCanvasElement;

  /** Scale, logical size, DPR cap, stroke floor, hit tolerance (shared with the drivers). */
  private _view: View;
  private _textLayer: HTMLElement | null = null;
  private _render: RenderDriver;
  private _mouse: MouseDriver;
  private _selectionDriver: SelectionDriver | null = null;
  private _selectionOptions: Omit<SelectionDriverOptions, "scale" | "touch">;
  private _controllers: Record<DrawTool, DrawingController<DrawShape>>;
  private _mergeHighlights: boolean;
  private _boundsPolicy: BoundsPolicy;
  private _syncPageSize: boolean;
  private _touch: boolean;
  private _enablePing: boolean;
  private _defaultActivationAnimation: ActivationAnimationType;
  private _pings = new Map<string, PingEffect>();

  /** Draw-tool preview (rubber band, polygon in progress, text selection). */
  private _preview: DrawShape | null = null;
  /** The document gesture this view started, while it runs. */
  private _gesture: DocumentGesture | null = null;
  /** Set while this view ends its own gesture (its gestureChange is expected). */
  private _ending = false;
  /** Style of the draw gesture (the polygon candidate is built with it). */
  private _drawStyle: ShapeStyle | null = null;
  private _polygonId: string | null = null;

  /**
   * A pointer press of ours is under way, and the tool whose controller took it: it keeps
   * the press's moves, release and cancel (`"select"` for an adjusting press, whatever the
   * active tool).
   */
  private _pressed = false;
  private _pressTool: DrawTool | null = null;
  /** The polygon's clicks before the press under way (a cancelled touch goes back to them). */
  private _clicksBefore = 0;
  /** The latest press came from a finger or pen (see `PagePolygonController.tapCursor`). */
  private _pressTouch = false;
  private _onDragPreview: (() => void) | undefined;
  /** Where the pointer was at the latest press, move or hover (page units; NaN: never here). */
  private _lastPoint: Point = { x: NaN, y: NaN };
  /** The edited polygon's points as last seen (see `_noteVertexPoints`). */
  private _polyKey: string | null = null;
  /**
   * The edited polygon's points changed under a pointer that has not moved since: a Delete
   * with no vertex under the pointer is used up. Ends with a pointer move, a press or a
   * change of selection.
   */
  private _hoverStale = false;
  /** The guard went up in this very flush (the selection change that follows is part of it). */
  private _pointsFlush = false;
  private _pointsOrigin = "";
  /** The cursor over nothing: the tool's, once a tool gave one (null: the host's own). */
  private _restCursor: string | null = null;
  /** The canvas's own cursor, the one the view wrote over. */
  private _hostCursor: string;
  /** The cursor the view last gave the canvas (the canvas's own until it gives one). */
  private _cursor: string;
  /** The same as the canvas reads it back (a browser rewrites a `url()`). */
  private _shownCursor: string;
  /**
   * The kind of the drag a host change settled while the pointer is still down:
   * the next move begins a new gesture of this kind (see `_resumeDrag`).
   */
  private _resume: string | null = null;

  private _index: SpatialIndex<DrawShape>;
  /** What the index was built for: the page's version, and the view's scale and stroke floor. */
  private _indexKey: { version: number; scale: number; minStrokePx: number } | null = null;
  private _renderCache: {
    base: readonly DocShape[];
    working: readonly DocShape[] | null;
    list: DrawShape[];
  } | null = null;
  private _selectionCache: { sel: unknown; set: Set<string> } | null = null;
  private _byId: { list: readonly DocShape[]; map: Map<string, DocShape> } | null = null;

  /** Whether the tool adjusted the selection at the last `_invalidate` (its handles showed) */
  private _adjusted: boolean | null = null;

  private _unsubscribe: (() => void)[] = [];
  private _destroyed = false;

  constructor(
    doc: DocumentCore,
    pageId: PageIdInput,
    canvas: HTMLCanvasElement,
    options: PageViewOptions = {}
  ) {
    this.document = doc;
    this.pageId = toPageId(pageId);
    this.canvas = canvas;
    this._selectionOptions = options.selectionOptions ?? {};
    this._mergeHighlights = options.mergeHighlights ?? true;
    this._boundsPolicy = options.boundsPolicy ?? "constrain";
    this._touch = options.touch !== false;
    this._enablePing = options.enablePing ?? true;
    this._defaultActivationAnimation = options.defaultActivationAnimation ?? "ping";
    this._syncPageSize = options.syncPageSize ?? !doc.getPageInfo(this.pageId);
    this._onDragPreview = options.onDragPreview;

    const getText = options.getText;
    this._controllers = {
      select: new ResumableSelectController(),
      rect: new RectController(),
      ellipse: new EllipseController(),
      polygon: new PagePolygonController(),
      freehand: new FreehandController(),
      highlight: createHighlightController(),
      text: createTextController({
        getTextStyle: () => this.document.textStyle as TextStyle,
        ...(getText ? { getText } : {}),
      }),
      "text-highlight": createTextHighlightController(),
      "text-unhighlight": createTextHighlightController(),
    };

    this._hostCursor = this._shownCursor = this._cursor = canvas.style.cursor;
    const perf = createPerformanceConfig(options.performanceConfig);
    this._view = createView({
      scale: options.scale,
      minStrokePx: toMinStrokePx(options.minStrokePx),
      maxDevicePixelRatio: perf.rendering.maxDevicePixelRatio,
    });
    this._render = new RenderDriver(
      canvas,
      {
        getShapes: () => this._shapesForRender(),
        getSelectedIds: () => this._selectedOnPage(),
        getPreviewShape: () => this._preview,
        getEditState: () => this._editState(),
        getPingEffects: () => this._activePings(),
        isReadOnly: () => this.document.readOnly,
        paintSelection: (ctx) => this._paintCommonFrame(ctx),
      },
      {
        backgroundColor: options.backgroundColor ?? "transparent",
        view: this._view,
        useDirtyRects: perf.useDirtyRects,
        rendering: perf.rendering,
      }
    );

    // The mouse is driven by mouse events, touch and pen (with `touch` on) by
    // pointer events: develop's input, as it is.
    this._mouse = new MouseDriver(
      canvas,
      {
        onPress: (event, point) => {
          // what kind of pointer this press is (a MouseEvent has no pointerType: the mouse)
          const kind = (event as { pointerType?: string }).pointerType;
          this._pressTouch = kind === "touch" || kind === "pen";
          options.onBeforePress?.(event, point);
        },
        onStart: (point, mods) => {
          this._onStart(point, mods);
          this._updateCursor();
        },
        onMove: (point, mods) => this._onMove(point, mods),
        onEnd: () => {
          this._onEnd();
          this._updateCursor();
        },
        onDblClick: (point, mods) => this._onDblClick(point, mods),
        onHover: (point, mods) => {
          this._onHover(point, mods);
          this._updateCursor();
        },
        // The browser took a touch or pen gesture (or the system did)
        onCancel: () => this._cancelPress(),
      },
      {
        view: this._view,
        disabled: false,
        clamp: options.clampInput ?? true,
        // Clamp to the page, which may be larger or smaller than the canvas
        getLogicalSize: () => {
          const size = this.getPageSize();
          return { width: size.width * this._view.scale, height: size.height * this._view.scale };
        },
        ownsTouch: this._touch ? (point) => this._ownsTouch(point) : undefined,
      }
    );

    this._index = new SpatialIndex<DrawShape>(
      (shape) => {
        const bounds = getShapeBounds(shape, this._render.getMeasureContext());
        const stroked = shape.style.stroke !== undefined && shape.style.stroke !== "none";
        if (!stroked) return bounds;
        // A stroke reaches half its drawn width past the geometry. The drawn
        // width depends on the scale (screen-space strokes, the `minStrokePx`
        // floor), so the index is rebuilt when either changes.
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
    this._syncPage();
    this._updateTouchAction();

    // A web font came: text is measured and painted afresh. Painting can start a load itself, but
    // each font once, so this ends. (No `document.fonts` in jsdom.)
    const fonts = canvas.ownerDocument.fonts as FontFaceSet | undefined;
    const onFonts = (): void => {
      this._render.clearMeasureCache();
      if (doc.getPageShapes(this.pageId).some((s) => s.type === "text")) this.remeasureText();
    };
    fonts?.addEventListener("loadingdone", onFonts);

    this._unsubscribe.push(
      () => fonts?.removeEventListener("loadingdone", onFonts),
      doc.on("toolChange", () => this._onToolChange()),
      doc.on("readOnlyChange", () => this._onReadOnlyChange()),
      doc.on("gestureChange", (info, reason) => this._onGestureChange(info, reason)),
      // vertex editing is for one selected polygon of this page, while this is the active
      // page: it ends with any of the three
      doc.on("selectionChange", (e) => {
        // a selection change that comes with the points' own change (an undo, a redo, a sync
        // restores the selection too) leaves the guard; the person's or the host's own ends it
        const withPoints = this._pointsFlush && e.origin === this._pointsOrigin;
        this._pointsFlush = false;
        if (!withPoints) this._hoverStale = false;
        this._leaveStaleVertexEditing();
      }),
      doc.on("shapesChange", (_pid, _shapes, meta) => {
        this._leaveStaleVertexEditing();
        this._noteVertexPoints(meta.origin);
        this._refreshVertexHover();
      }),
      doc.on("activePageChange", () => this._leaveStaleVertexEditing()),
      doc.attachView(this.pageId, {
        invalidate: () => this._invalidate(),
        ping: (id, o) => this._playPing(id, o),
      })
    );

    if (options.textLayer) this.setTextLayer(options.textLayer);
    // A tool chosen before the view existed gets its cursor too (a tool change sets
    // it; Select is left to the host's own)
    if (doc.tool !== "select") this._setToolCursor();
    this._invalidate(); // the first frame, with or without the handles

    let set = VIEWS.get(doc);
    if (!set) {
      set = new Set();
      VIEWS.set(doc, set);
    }
    set.add(this);
  }

  // ===========================================================================
  // LIFECYCLE AND SIZE
  // ===========================================================================

  /** Detach from the document and the canvas. The document keeps every mark and the history. */
  destroy(): void {
    if (this._destroyed) return;
    this.cancel();
    this._destroyed = true;
    this._mouse.destroy();
    if (this._touch) this.canvas.style.touchAction = "";
    // Only the view's own cursor is taken back: one the host set since then stays
    if (this.canvas.style.cursor === this._shownCursor) {
      this.canvas.style.cursor = this._hostCursor;
    }
    for (const off of this._unsubscribe) off();
    this._unsubscribe = [];
    this._selectionDriver?.destroy();
    this._selectionDriver = null;
    this._render.destroy();
    VIEWS.get(this.document)?.delete(this);
  }

  getScale(): number {
    return this._view.scale;
  }

  /** Canvas CSS pixels per page unit. Marks keep their page coordinates. */
  setScale(scale: number): void {
    const { x, y } = this._lastPoint;
    const k = this._view.scale / scale;
    this._lastPoint = { x: x * k, y: y * k }; // the pointer itself did not move on the canvas
    this._render.setScale(scale); // sets the shared view; also forces a full redraw
    this._selectionDriver?.setScale(scale);
    this._syncPage();
    this._updateCursor();
  }

  /**
   * Change the cap on the device pixel ratio the canvas buffer is sized by (the
   * `performanceConfig.rendering.maxDevicePixelRatio` option; `undefined` or a
   * value that is not a positive finite number: no cap). Only the buffer is
   * affected: the CSS size, pointer input and hit tests stay as they are.
   */
  setMaxDevicePixelRatio(ratio: number | undefined): void {
    this._render.setMaxDevicePixelRatio(ratio);
  }

  /**
   * Change the thinnest a stroke is drawn, in CSS pixels (0, `undefined` or
   * anything but a positive finite number: no floor). Display only; hit tests
   * use the new width.
   */
  setMinStrokePx(px: number | undefined): void {
    this._render.setMinStrokePx(toMinStrokePx(px));
    this._invalidate();
  }

  /** Canvas size in CSS pixels (the buffer follows devicePixelRatio, capped). */
  setDimensions(width: number, height: number): void {
    this._render.setDimensions(width, height);
    this._syncPage();
  }

  getDimensions(): { width: number; height: number } {
    return this._render.getDimensions();
  }

  /** The page size in page units (the document's, else the canvas size / scale). */
  getPageSize(): PageSize {
    const info = this.document.getPageInfo(this.pageId);
    return info ? { width: info.width, height: info.height } : this._canvasPageSize();
  }

  private _canvasPageSize(): PageSize {
    const d = this._render.getDimensions();
    return { width: d.width / this._view.scale, height: d.height / this._view.scale };
  }

  private _syncPage(): void {
    if (!this._syncPageSize) return;
    const size = this._canvasPageSize();
    const info = this.document.getPageInfo(this.pageId);
    if (info && info.width === size.width && info.height === size.height) return;
    this.document.definePage(this.pageId, size);
  }

  setBackgroundColor(color: string): void {
    this._render.setBackgroundColor(color);
  }

  setClampInput(clamp: boolean): void {
    this._mouse.setClamp(clamp);
  }

  setBoundsPolicy(policy: BoundsPolicy): void {
    this._boundsPolicy = policy;
  }

  getBoundsPolicy(): BoundsPolicy {
    return this._boundsPolicy;
  }

  /** Redraw the whole canvas at the next frame. */
  render(): void {
    this._invalidate(true);
  }

  /** Whether a DOM node belongs to this page (its canvas or text layer). */
  containsTarget(target: Node | null): boolean {
    if (!target) return false;
    return (
      this.canvas === target ||
      this.canvas.contains(target) ||
      (this._textLayer !== null && this._textLayer.contains(target))
    );
  }

  // ===========================================================================
  // TEXT LAYER AND TEXT SELECTION
  // ===========================================================================

  /**
   * Set or clear the text layer: text read under a mark when it commits, and the
   * text-highlight tools (this page's own selection driver, develop's, with touch
   * when `touch` is on; the document-wide one for selections across pages is
   * engine stage 7).
   */
  setTextLayer(textLayer: HTMLElement | null): void {
    this._selectionDriver?.destroy();
    this._selectionDriver = null;
    this._textLayer = textLayer;
    if (textLayer) {
      this._selectionDriver = new SelectionDriver(
        this.canvas,
        textLayer,
        {
          onSelectionChange: (rects) => this.setTextSelectionPreview(rects),
          onSelectionEnd: (rects, text) => {
            this.setTextSelectionPreview(null);
            this.applyTextSelection(rects, text);
          },
          onSelectionCancel: () => this.setTextSelectionPreview(null),
        },
        {
          scale: this._view.scale,
          mergeHighlights: this._mergeHighlights,
          ...this._selectionOptions,
          touch: this._touch,
        }
      );
      this._updateSelectionDriver();
    }
  }

  getTextLayer(): HTMLElement | null {
    return this._textLayer;
  }

  /** Enabled for the text-highlight tools while the document is editable. */
  private _updateSelectionDriver(): void {
    if (!this._selectionDriver) return;
    if (TEXT_SELECTION_TOOLS.has(this.document.tool) && !this.document.readOnly) {
      this._selectionDriver.enable();
    } else {
      this._selectionDriver.disable();
    }
  }

  /**
   * Show the live preview of a text selection on this page (rects in page
   * units), or clear it with null.
   */
  setTextSelectionPreview(rects: Bounds[] | null): void {
    if (!rects || rects.length === 0) {
      if (this._preview?.id !== "preview-text-highlight") return;
      this._preview = null;
      this._invalidate();
      return;
    }
    const eraser = this.document.tool === "text-unhighlight";
    this._preview = {
      id: "preview-text-highlight",
      type: "text-highlight",
      rects,
      text: "",
      style: {
        ...DEFAULT_TEXT_HIGHLIGHT_STYLE,
        fill: eraser ? "#ff6b6b" : (DEFAULT_TEXT_HIGHLIGHT_STYLE.fill ?? "#FFEB3B"),
        fillOpacity: (DEFAULT_TEXT_HIGHLIGHT_STYLE.fillOpacity ?? 0.4) * 0.7,
      },
    } as DrawShape;
    this._invalidate();
  }

  private _pageHighlights(): TextHighlightShape[] {
    return this.document
      .getPageShapes(this.pageId)
      .filter((s): s is DocShape & TextHighlightShape => s.type === "text-highlight");
  }

  /**
   * Apply a finished text selection with the current tool, as one undoable
   * transaction: `"text-unhighlight"` erases the rects from this page's
   * highlights, any other tool adds a highlight (merged with the ones it
   * overlaps). `rects` are in page units. Inside a `doc.transact` the change
   * joins that transaction. (The text rules of a merge or an erase are develop's
   * as they are; the ruled ones are engine stage 7.)
   */
  applyTextSelection(rects: Bounds[], text: string): void {
    if (rects.length === 0) return;
    const doc = this.document;
    if (doc.readOnly) return;
    const pid = this.pageId;

    if (doc.tool === "text-unhighlight") {
      const existing = this._pageHighlights();
      if (existing.length === 0) return;
      // Each piece left reads the whole words its rects still cover.
      const layer = this._textLayer;
      const scale = this._view.scale;
      const result = subtractFromExistingHighlights(rects, existing, {
        textOf: layer
          ? (r) => extractWordsFromBounds(layer, r, scale, undefined, true)
          : undefined,
      });
      if (
        result.removedIds.length === 0 &&
        result.modifiedShapes.length === 0 &&
        result.splitShapes.length === 0
      ) {
        return;
      }
      doc.transact(
        "Erase",
        (tx) => {
          for (const id of result.removedIds) tx.remove(id, pid);
          for (const s of result.modifiedShapes) tx.update(s, pid);
          for (const s of result.splitShapes) tx.add(pid, s);
        },
        { origin: "user" }
      );
      return;
    }

    let shape: DrawShape = createTextHighlightShape(rects, text, DEFAULT_TEXT_HIGHLIGHT_STYLE);
    let mergedIds: string[] = [];
    if (this._mergeHighlights) {
      const existing = this._pageHighlights();
      if (existing.length > 0) {
        const result = mergeWithExistingHighlights(shape as TextHighlightShape, existing);
        shape = result.shape;
        mergedIds = result.mergedIds;
      }
    }
    const added = shape;
    doc.transact(
      "Highlight",
      (tx) => {
        for (const id of mergedIds) tx.remove(id, pid);
        tx.add(pid, added);
      },
      { origin: "user" }
    );
  }

  /**
   * The text a mark carries when it commits, with the union rule: a mark that
   * is new here and already holds a non-empty text keeps it (a host's), otherwise
   * the text under it is read from the layer. A mark whose geometry did not
   * change (`before`) is left alone. Never wipes stored text because the layer
   * has nothing rendered yet. The facade's `addShape` uses it too.
   */
  readShapeText(shape: DrawShape, before?: DrawShape): DrawShape {
    const layer = this._textLayer;
    if (!layer || !shapeWantsCapturedText(shape)) return shape;
    if (before && sameGeometry(before, shape)) return shape;
    if (!before && (shape.text ?? "") !== "") return shape;
    let extracted;
    try {
      extracted = extractShapeText(shape, { textLayer: layer, scale: this._view.scale });
    } catch {
      return shape;
    }
    // Always updated when the layer was read, an empty text included (a mark over a
    // blank zone), unless the layer has nothing rendered at all
    if (extracted.source !== "dom-intersection") return shape;
    if (extracted.content === "" && (shape.text ?? "") !== "" && !layerHasText(layer)) {
      return shape;
    }
    return { ...shape, text: extracted.content };
  }

  // ===========================================================================
  // HIT TESTING
  // ===========================================================================

  private _ensureIndex(): readonly DocShape[] {
    const shapes = this.document.getPageShapes(this.pageId);
    const key = {
      version: this.document.getPageVersion(this.pageId),
      scale: this._view.scale,
      minStrokePx: this._view.minStrokePx,
    };
    const built = this._indexKey;
    if (
      !built ||
      built.version !== key.version ||
      built.scale !== key.scale ||
      built.minStrokePx !== key.minStrokePx
    ) {
      this._index.rebuild(shapes as DocShape[]);
      this._indexKey = key;
    }
    return shapes;
  }

  /**
   * Topmost selectable mark of this page at a point (page units). The stroke
   * tolerance is constant on screen (CSS pixels), whatever the scale.
   */
  hitTest(point: Point): DocShape | null {
    const shapes = this._ensureIndex();
    const tolerance = hitToleranceUnits(this._view);
    const ctx = this._render.getMeasureContext();
    // The indexed bounds include the drawn stroke width; a click is also hit by
    // the tolerance outside them, so the query reaches that far.
    const candidates = this._index.queryPoint(point, tolerance);
    if (candidates.length === 0) return null;
    const ids = new Set(candidates.map((c) => c.id));
    const selectable = filterSelectableShapes(shapes as DocShape[]);
    for (let i = selectable.length - 1; i >= 0; i--) {
      const shape = selectable[i]!;
      if (ids.has(shape.id) && isPointInShape(point, shape, tolerance, ctx, this._view)) {
        return shape;
      }
    }
    return null;
  }

  // ===========================================================================
  // RENDER STATE
  // ===========================================================================

  /**
   * Draw again at the next frame: what differs from the last one, or (`full`) all of it.
   * Full for what the driver cannot see by comparing marks, selection and preview.
   */
  private _invalidate(full = false): void {
    if (this._destroyed) return;
    const adjusts = this._adjusts();
    // Handles show only where a press on them would resize: for several marks, on the
    // frame around them all (`_paintCommonFrame`)
    this._view.hideHandles = this._selectedOnPage().size > 1 || !adjusts;
    // What changes the picture (a host's move, an undo) may change what is under a still pointer
    this._updateCursor();
    if (full || adjusts !== this._adjusted) this._render.forceFullRedraw();
    else this._render.requestRender();
    this._adjusted = adjusts;
  }

  /** The page's marks, with this page's gesture working copies in place. */
  private _shapesForRender(): DrawShape[] {
    const base = this.document.getPageShapes(this.pageId);
    const g = this.document.gesture;
    const working = g && g.pageId === this.pageId && g.shapes.length > 0 ? g.shapes : null;
    const cache = this._renderCache;
    if (cache && cache.base === base && cache.working === working) return cache.list;
    let list: DrawShape[];
    if (!working) {
      list = base as DocShape[];
    } else {
      // New marks of a draw gesture are shown by the preview; only updates overlay.
      const byId = new Map(working.map((s) => [s.id, s] as const));
      list = base.map((s) => byId.get(s.id) ?? s);
    }
    this._renderCache = { base, working, list };
    return list;
  }

  private _selectedOnPage(): Set<string> {
    const sel = this.document.getSelection();
    if (this._selectionCache?.sel === sel) return this._selectionCache.set;
    const set = new Set(sel.byPage.get(this.pageId) ?? []);
    this._selectionCache = { sel, set };
    return set;
  }

  /**
   * Several marks selected on this page are resized together, from the handles of the frame
   * around them. It is painted only while those handles work: with a mark among them that
   * cannot be edited, or a tool that does not adjust, each mark has just its own frame.
   */
  private _paintCommonFrame(ctx: CanvasRenderingContext2D): void {
    const ids = this._selectedOnPage();
    if (ids.size < 2 || !this._adjusts()) return;
    const marks = this._shapesForRender().filter((s) => ids.has(s.id));
    const bounds = mergeBounds(marks.map((s) => getShapeBounds(s, ctx)));
    if (bounds && marks.every(isShapeEditable)) renderSelectionFrame(ctx, bounds, true);
  }

  private _editState(): ShapeEditState | null {
    const vertex = this._select().getVertexEditState();
    return vertex ? { shapeId: vertex.shapeId, mode: "vertex", data: vertex } : null;
  }

  // ===========================================================================
  // PING
  // ===========================================================================

  /**
   * Play a ping over a mark of this page, or over several marks together (no-op
   * when pings are off). Ids that are not on this page are skipped. The three
   * built-in presets, `type`, `duration` and `color`; timing, stagger, order and
   * reduced motion come with the ping port (stage 9).
   */
  ping(target: string | readonly string[], options?: DocumentPingOptions): void {
    this._playPing(target, options);
  }

  private _playPing(target: string | readonly string[], options?: DocumentPingOptions): void {
    if (!this._enablePing) return;
    const onPage = this.document.getPageShapes(this.pageId);
    const type = (options?.type ?? this._defaultActivationAnimation) as ActivationAnimationType;
    const startTime = performance.now();
    let played = false;
    for (const id of typeof target === "string" ? [target] : new Set(target)) {
      if (!onPage.some((s) => s.id === id)) continue;
      this._pings.set(id, {
        shapeId: id,
        startTime,
        duration: options?.duration ?? defaultDurationForAnimation(type),
        color: options?.color ?? defaultColorForAnimation(type),
        type,
      });
      played = true;
    }
    if (played) this._invalidate();
  }

  isPingEnabled(): boolean {
    return this._enablePing;
  }

  setEnablePing(enablePing: boolean): void {
    this._enablePing = enablePing;
    if (!enablePing) {
      this._pings.clear();
      this._invalidate();
    }
  }

  getDefaultActivationAnimation(): ActivationAnimationType {
    return this._defaultActivationAnimation;
  }

  setDefaultActivationAnimation(type: ActivationAnimationType): void {
    this._defaultActivationAnimation = type;
  }

  private _activePings(): PingEffect[] {
    if (this._pings.size === 0) return [];
    const now = performance.now();
    const active: PingEffect[] = [];
    for (const [id, effect] of this._pings) {
      if (now - effect.startTime >= effect.duration) this._pings.delete(id);
      else active.push(effect);
    }
    return active;
  }

  // ===========================================================================
  // DOCUMENT EVENTS
  // ===========================================================================

  private _onToolChange(): void {
    this.cancel();
    // Always written, and the tool's own: the pointer's next move says what it is over
    this._setToolCursor();
    this._updateTouchAction();
    this._updateSelectionDriver();
  }

  /**
   * Vertex editing belongs to one polygon of this page that is selected, while this
   * is the document's active page. When the selection moves off it (a press on
   * another page, a host select), the polygon is gone from the page (an undo, a host
   * sync) or another page (or none) becomes the active one, the view leaves the mode,
   * so it stops drawing handles, stops claiming touches and stops answering keys.
   */
  private _leaveStaleVertexEditing(): void {
    const select = this._select();
    const edit = select.getVertexEditState();
    if (!select.isVertexEditing() || !edit) return;
    const doc = this.document;
    const here = doc.getPageShapes(this.pageId).some((s) => s.id === edit.shapeId);
    if (here && doc.activePageId === this.pageId && doc.getSelection().ids.includes(edit.shapeId)) {
      return;
    }
    select.exitVertexEdit();
    this._polyKey = null;
    this._hoverStale = false;
    this._invalidate();
  }

  /** The edited polygon's points as a string, or null when no polygon of this page is in vertex editing. */
  private _vertexPointsKey(): string | null {
    const select = this._select();
    const edit = select.getVertexEditState();
    if (!select.isVertexEditing() || !edit) return null;
    const shape = this.document.getPageShapes(this.pageId).find((s) => s.id === edit.shapeId);
    return shape ? JSON.stringify((shape as unknown as { points?: unknown }).points ?? null) : null;
  }

  /**
   * The marks of the page changed: when the edited polygon's points changed, whatever the
   * origin (an undo, a redo, a host sync, a nudge, a vertex drag or delete of the person's
   * own), they changed under a pointer that has not moved, so the next Delete with no vertex
   * under it is used up (`handleKey`), until the pointer moves, a press, or the selection
   * changes by the person or the host (a selection change that comes with the points, as
   * an undo's does, leaves it).
   */
  private _noteVertexPoints(origin: string): void {
    const before = this._polyKey;
    const now = (this._polyKey = this._vertexPointsKey());
    if (before !== null && now !== null && before !== now) {
      this._hoverStale = true;
      this._pointsFlush = true;
      this._pointsOrigin = origin;
      // the selection change of the same flush is synchronous: after this it is another one
      queueMicrotask(() => {
        this._pointsFlush = false;
      });
    }
  }

  /**
   * The marks of the page changed (an undo, a host sync, the end of a vertex drag) while a
   * polygon is in vertex editing: the vertex and edge the pointer was over were read from
   * the points before, so a Delete would take a vertex that is not under it (or none that
   * exists). Read them again at the pointer's last position. Never during a press or a
   * vertex drag: a settled drag is resumed by `resumeDrag`, and no commit happens in one;
   * the end of a press that settled one reads them again (`_onEnd`, `_dropPress`).
   */
  private _refreshVertexHover(): void {
    const select = this._select();
    const edit = select.getVertexEditState();
    if (!select.isVertexEditing() || !edit || edit.draggingVertexIndex !== null || this._pressed) return;
    select.onMove(this._lastPoint, { shift: false, ctrl: false, alt: false });
    this._invalidate();
  }

  private _onReadOnlyChange(): void {
    this.cancel();
    this._updateTouchAction();
    this._updateSelectionDriver();
    this._invalidate(true); // the selection's frame comes or goes
  }

  /**
   * The document ended this view's gesture: Escape, a tool change, another page's
   * press, or a host change that settled a drag (`"settled"`). When it was a
   * settled move, resize or vertex drag and the pointer is still down, the drag
   * goes on: the next move begins a new gesture of the same kind (`_resumeDrag`).
   * Anything else drops this view's work.
   */
  private _onGestureChange(_info: GestureInfo | null, reason?: GestureEndReason): void {
    // A polygon that opens or closes, on any page, hides or shows this page's handles
    if (this._selectedOnPage().size > 0) this._invalidate();
    const g = this._gesture;
    if (!g || this._ending || g.active) return;
    this._gesture = null;
    if (
      reason === "settled" &&
      this._pressed &&
      this._pressTool === "select" &&
      (g.kind === "move" || g.kind === "resize" || g.kind === "vertex") &&
      !this.document.readOnly
    ) {
      this._resume = g.kind;
      return;
    }
    this.cancel();
  }

  private _setToolCursor(): void {
    this._setCursor((this._restCursor = TOOL_CONFIGS[this.document.tool]?.cursor ?? "default"));
  }

  /**
   * The cursor says what a press would do where the pointer last was (Select and the
   * drawing tools alike): a handle's resize cursor, also while it is dragged; `move` over a
   * selected, editable mark and `grabbing` while it is moved; else the tool's own (the
   * host's, until a tool gave one). The view writes over its own cursor only: one the host
   * set since the view's last stays, until a tool change or until the host clears it.
   */
  private _updateCursor(): void {
    if (this._destroyed) return;
    const now = this.canvas.style.cursor;
    if (now !== this._shownCursor) {
      if (now) return;
      this._hostCursor = this._shownCursor = this._cursor = now;
    }
    const select = this._select();
    let cursor = this._restCursor ?? this._hostCursor;
    if (!this.document.readOnly) {
      const held = select.isTransforming();
      const grab = held
        ? (select.getActiveHandle() ?? true)
        : !this._pressed && !select.isVertexEditing() && this._grabAt(this._lastPoint);
      if (grab === true) cursor = held ? "grabbing" : "move";
      else if (grab) cursor = getHandleCursor(grab);
    }
    if (cursor !== this._cursor) this._setCursor(cursor);
  }

  private _setCursor(cursor: string): void {
    // A tool change writes over the host's: that one is what `destroy` gives back
    if (this.canvas.style.cursor !== this._shownCursor) this._hostCursor = this.canvas.style.cursor;
    this.canvas.style.cursor = this._cursor = cursor;
    this._shownCursor = this.canvas.style.cursor;
  }

  /**
   * The canvas's `touch-action` by the tool (see `touchActionFor`): the page
   * scrolls and zooms under a finger with Select and in readOnly; a touch that
   * lands on something to drag is claimed at the finger-down instead
   * (`_ownsTouch`). With `touch: false` the canvas's own value stays.
   */
  private _updateTouchAction(): void {
    if (!this._touch) return;
    this.canvas.style.touchAction = touchActionFor(
      this.document.readOnly || this.document.tool === "select"
    );
  }

  /**
   * Whether a touch or pen press at `point` is ours (a draw, or a drag of what is
   * selected) or the browser's (a scroll, a pinch): asked at the finger-down.
   */
  private _ownsTouch(point: Point): boolean {
    if (this.document.readOnly) return false; // nothing to drag: a tap still selects
    if (this.document.tool !== "select") return true;
    return !!this._select().grabsPoint(point, this._context());
  }

  // ===========================================================================
  // INPUT
  // ===========================================================================

  /**
   * Drop this view's in-progress work: the press, controller state (vertex
   * editing included), the preview, and its gesture if it still runs.
   */
  cancel(): void {
    this._endPress();
    for (const tool of Object.keys(this._controllers) as DrawTool[]) {
      this._controllers[tool]?.onCancel();
    }
    this._preview = null;
    this._drawStyle = null;
    this._polygonId = null;
    const g = this._gesture;
    this._gesture = null;
    if (g?.active) this._endOwnGesture(() => g.cancel());
    this._invalidate();
  }

  /**
   * The browser took the touch or pen press under way (a scroll, a zoom) or the
   * system interrupted it. During an open polygon only that press's own vertex
   * is dropped and the clicks before it stay, so the next tap goes on (with
   * nothing left, the polygon is dropped). Anything else is dropped as a whole.
   */
  private _cancelPress(): void {
    if (!this._gesture?.multiClick || this._clicksBefore < 1) {
      this.cancel();
      return;
    }
    this._endPress();
    const polygon = this._controllers.polygon as PagePolygonController;
    this._applyDraw(polygon.keepClicks(this._clicksBefore, true), true);
  }

  /**
   * Undo while this view's polygon is open (owner, 2026-12-07, "Remove the last
   * point"): take back its last click; on the first one the polygon is dropped.
   * No step is recorded and redo is left alone. The document calls it (the
   * polygon gesture's `takeBack`) from `undo()`. False when no polygon is open
   * here, or a press is under way.
   */
  private _undoClick(): boolean {
    if (!this._gesture?.multiClick || this.isPressed()) return false;
    const polygon = this._controllers.polygon as PagePolygonController;
    const clicks = polygon.clicks;
    if (clicks <= 1) this.cancel();
    else this._applyDraw(polygon.keepClicks(clicks - 1), true);
    return true;
  }

  /**
   * The canvas's measuring context (text extents), for a host that applies the
   * bounds policy itself (the `Doodl` facade).
   *
   * @internal
   */
  getMeasureContext(): CanvasRenderingContext2D {
    return this._render.getMeasureContext();
  }

  /**
   * Forget every measured text width and rebuild the hit-test index (a web font
   * that placed text uses has loaded, or the host replaced its marks).
   *
   * @internal
   */
  remeasureText(): void {
    this._render.clearMeasureCache();
    this._indexKey = null;
    this._invalidate(true);
  }

  /**
   * A pointer press of this view is under way (the button or finger is down).
   *
   * @internal
   */
  isPressed(): boolean {
    return this._pressed || this._mouse.isActive();
  }

  /**
   * Whether this view has work under way that Escape cancels (level 2 of the
   * binder's Escape table): a press, a drag of marks or of a vertex, a polygon
   * under way, a text-selection drag (its preview). Develop's
   * `_gestureInProgress`, for a view.
   *
   * @internal
   */
  isBusy(): boolean {
    return (
      this._pressed ||
      this._preview !== null ||
      this._gesture?.active === true ||
      this._mouse.isActive()
    );
  }

  /**
   * A key the document binder offers this view first: vertex deletion while
   * editing a polygon, and Escape leaving vertex editing (a view-local mode:
   * the key is used). Returns true when the view used it.
   *
   * `repeat` is the key's auto-repeat (`event.repeat`: the key is held). A held Delete
   * in vertex editing never falls back to the document's delete: once the hovered
   * vertex is gone, the repeats find none and are used up here (true, nothing done),
   * so holding the key takes vertices and never the whole polygon. A single press with
   * no vertex to take stays the document's (false), except while the polygon's points
   * changed under a pointer that has not moved (an undo, a redo, a host sync): then it
   * is used up too, until the pointer moves, a press or the selection changes.
   */
  handleKey(key: string, modifiers: DrawModifiers, repeat = false): boolean {
    if (this.document.readOnly) return false;
    const select = this._select();
    if (!select.isVertexEditing()) return false;
    const action = select.onKeyDown(key, modifiers, this._context());
    const updates = action.updateShapes;
    if (!updates || updates.length === 0) {
      if (key === "Escape" && !select.isVertexEditing()) {
        this._invalidate();
        return true;
      }
      return (repeat || this._hoverStale) && (key === "Delete" || key === "Backspace");
    }
    const pid = this.pageId;
    this.document.transact(
      "Edit",
      (tx) => {
        for (const s of updates) tx.update(this.readShapeText(s, tx.get(s.id, pid)), pid);
      },
      { origin: "user" }
    );
    this._invalidate();
    return true;
  }

  private _select(): ResumableSelectController {
    return this._controllers.select as ResumableSelectController;
  }

  private _context(): ControllerContext<DrawShape> {
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- the getters below read live
    const view = this;
    const doc = this.document;
    const pid = this.pageId;
    return {
      // Read live: a controller keeps its context between pointer events
      get shapes() {
        return doc.getPageShapes(pid) as DrawShape[];
      },
      get selectedIds() {
        return [...(doc.getSelection().byPage.get(pid) ?? [])];
      },
      // Asked for every selected mark at each pointer move: a search each would be quadratic
      getShape: (id) => {
        const list = doc.getPageShapes(pid);
        if (view._byId?.list !== list) {
          view._byId = { list, map: new Map(list.map((s) => [s.id, s])) };
        }
        return view._byId.map.get(id);
      },
      findShapeAtPoint: (p) => view.hitTest(p),
      // Text extent is measured on the canvas, so selection and resize agree with what is drawn
      ctx: this._render.getMeasureContext(),
      get scale() {
        return view._view.scale;
      },
    };
  }

  private _toolNow(): DrawTool {
    return this.document.readOnly ? "select" : this.document.tool;
  }

  /**
   * Whether the active tool adjusts the selection: Select, or a listed drawing tool,
   * but not while a polygon is open (on any page): every press is the polygon's then.
   */
  private _adjusts(): boolean {
    const tool = this._toolNow();
    const listed: readonly DrawTool[] = this.document.selectionAdjustingTools;
    return tool === "select" || (listed.includes(tool) && !this.document.gesture?.multiClick);
  }

  /**
   * What a press at `point` would adjust of this page's selection, by the select
   * controller's own test: the handle it lands on, `true` on a selected, editable mark,
   * `false` when it adjusts nothing. No test at all while nothing is selected here.
   */
  private _grabAt(point: Point): HandlePosition | boolean {
    return (
      this._selectedOnPage().size > 0 &&
      this._adjusts() &&
      this._select().grabsPoint(point, this._context())
    );
  }

  private _styleFor(tool: DrawTool): ShapeStyle {
    return TOOL_CONFIGS[tool]?.styleOverride ?? this.document.style;
  }

  private _onStart(point: Point, mods: DrawModifiers): void {
    // A release that never came leaves its press open: it ends here
    if (this._pressed) this._onEnd();
    this._lastPoint = point;
    this._hoverStale = false;
    const doc = this.document;
    const tool = this._toolNow();
    const controller = this._controllers[tool];
    if (!controller) return;
    const style = this._styleFor(tool);

    if (TEXT_SELECTION_TOOLS.has(tool)) {
      // The selection driver owns text selection; the controller only passes through.
      controller.onStart(point, style, mods, this._context());
      doc.setActivePage(this.pageId);
      return;
    }

    if (tool === "select" || this._grabAt(point)) {
      // One gesture lock: while another page's gesture is under way, a press here
      // starts nothing, the selection included.
      const held = doc.gesture;
      if (held && held !== this._gesture) return;
      // With a drawing tool Shift is only the gesture's modifier: it never toggles the selection
      this._selectDown(point, tool === "select" ? mods : { ...mods, shift: false }, style);
      // The press is the select controller's to its end, whatever the tool
      this._beginPress("select");
      return;
    }

    // Draw tools: one gesture per draw; a polygon keeps its gesture across clicks.
    let g = this._gesture;
    if (!g || !g.active) {
      const polygon = tool === "polygon";
      g = doc.beginGesture(this.pageId, {
        kind: "draw",
        multiClick: polygon,
        // undo while it is open takes back its last click (`doc.undo()` asks this view)
        takeBack: polygon ? () => this._undoClick() : undefined,
      });
      if (!g) return; // another page's gesture holds the lock
      this._gesture = g;
      this._drawStyle = style;
      this._polygonId = tool === "polygon" ? generateShapeId() : null;
    }
    this._clicksBefore = controller instanceof PagePolygonController ? controller.clicks : 0;
    if (controller instanceof PagePolygonController) controller.tapCursor = this._pressTouch;
    this._applyDraw(controller.onStart(point, style, mods, this._context()), true);
    if (this._gesture) this._beginPress(tool);
  }

  private _selectDown(point: Point, mods: DrawModifiers, style: ShapeStyle): void {
    const doc = this.document;
    const select = this._select();
    const action = select.onStart(point, style, mods, this._context());

    const vertex = select.getVertexEditState();
    const kind = select.isTransforming()
      ? select.getTransformType() === "translate"
        ? "move"
        : "resize"
      : vertex && vertex.draggingVertexIndex !== null
        ? "vertex"
        : null;
    this._applySelection(action, mods, kind !== null || select.isVertexEditing());
    if (doc.readOnly || !kind) return;
    const g = doc.beginGesture(this.pageId, { kind });
    if (!g) {
      select.onCancel();
      return;
    }
    this._gesture = g;
    if (action.updateShapes) this._previewUpdates(action.updateShapes);
  }

  /**
   * What a Select press does to the document's selection. The controller sees
   * only this page's marks, so its answer is turned into the document's rules
   * (one selection across pages): Shift toggles the mark under the pointer in the
   * whole selection, a press on a mark replaces it, a press on bare paper clears
   * it, wherever the selected marks are. What the press landed on is the
   * controller's own hit test (`selectionClick`): no second one here.
   */
  private _applySelection(
    action: ControllerAction<DrawShape>,
    mods: DrawModifiers,
    engaged: boolean
  ): void {
    const doc = this.document;
    const pageId = this.pageId;
    const next = action.setSelection;
    const hit = action.selectionClick?.id ?? null;
    if (mods.shift) {
      if (next && hit) doc.click({ kind: "shape", id: hit }, { shift: true });
      else doc.setActivePage(pageId);
    } else if (next && next.length > 0) {
      if (hit && next.length === 1 && next[0] === hit) doc.click({ kind: "shape", id: hit });
      else doc.select(next, { origin: "user" });
    } else if (next || (!engaged && !hit)) {
      doc.click({ kind: "paper", pageId });
    } else {
      doc.setActivePage(pageId);
    }
  }

  /** Clamp working copies to the page and show them (no history, no shapesChange); false with no gesture to show them on. */
  private _previewUpdates(updates: DrawShape[]): boolean {
    const g = this._gesture;
    if (!g?.active) return false;
    g.setPreview(this._constrain(updates));
    return true;
  }

  private _constrain(shapes: DrawShape[]): DrawShape[] {
    const size = this.getPageSize();
    const ctx = this._render.getMeasureContext();
    const out: DrawShape[] = [];
    for (const shape of shapes) {
      const result = enforceShapeBounds(shape, size, this._boundsPolicy, ctx);
      if (result.status === "rejected") {
        console.warn("[Doodl] Shape update rejected:", result.reason);
        continue;
      }
      out.push(result.shape);
    }
    return out;
  }

  private _applyDraw(action: ControllerAction<DrawShape>, fromPress = false): void {
    if (action.preview !== undefined) this._preview = action.preview;
    if (action.clearPreview) this._preview = null;
    const g = this._gesture;

    if (action.addShape) {
      this._commitDraw(action.addShape);
    } else if (g?.active && g.multiClick) {
      if (action.clearPreview) {
        // a polygon closed with too few points
        this._endOwnGesture(() => g.cancel());
        this._gesture = null;
      } else if (fromPress) {
        this._updatePolygonCandidate();
      }
    } else if (action.setSelection) {
      this.document.select(action.setSelection, { origin: "user" });
    }
    this._invalidate();
  }

  /**
   * Keep the open polygon's finished form (its clicks, no rubber band) as the
   * gesture's working copy, so a press on another page or a tool change can
   * finish it (3+ points) or drop it.
   */
  private _updatePolygonCandidate(): void {
    const g = this._gesture;
    const preview = this._preview as (DrawShape & { points?: Point[] }) | null;
    if (!g?.active || !preview || preview.type !== "polygon" || !preview.points) return;
    const points = preview.points.slice(0, -1);
    if (points.length < 3) {
      if (g.shapes.length > 0) g.setPreview([]);
      return;
    }
    const candidate = {
      ...preview,
      id: this._polygonId ?? generateShapeId(),
      points,
      style: { ...(this._drawStyle ?? this.document.style) },
    } as DrawShape;
    g.setPreview([this.readShapeText(candidate)]);
  }

  private _commitDraw(shape: DrawShape): void {
    const g = this._gesture;
    this._preview = null;
    if (!g?.active) return;
    const result = enforceShapeBounds(
      shape,
      this.getPageSize(),
      this._boundsPolicy,
      this._render.getMeasureContext()
    );
    if (result.status === "rejected") {
      console.warn("[Doodl] Shape rejected:", result.reason);
      this._endOwnGesture(() => g.cancel());
    } else {
      const final = this.readShapeText(result.shape);
      this._endOwnGesture(() => {
        g.setPreview([final]);
        g.commit({ select: "new" });
      });
    }
    this._gesture = null;
    this._drawStyle = null;
    this._polygonId = null;
  }

  private _endOwnGesture(fn: () => void): void {
    this._ending = true;
    try {
      fn();
    } finally {
      this._ending = false;
    }
  }

  // --- the press (the mouse driver tracks the pointer; the view tracks its own work) ---

  private _beginPress(tool: DrawTool): void {
    this._pressed = true;
    this._pressTool = tool;
    this._resume = null;
  }

  private _endPress(): void {
    this._pressed = false;
    this._pressTool = null;
    this._resume = null;
    this._mouse.cancel();
  }

  private _onMove(point: Point, mods: DrawModifiers): void {
    if (!this._pressed || !this._pressTool) return;
    const tool = this._pressTool;
    const controller = this._controllers[tool];
    if (!controller) return;
    this._hoverStale = false;
    if (this._resume !== null && !this._resumeDrag()) {
      this._lastPoint = point;
      return;
    }
    this._lastPoint = point;
    const action = controller.onMove(point, mods);
    if (tool === "select") {
      if (action.updateShapes && this._previewUpdates(action.updateShapes)) this._onDragPreview?.();
      this._invalidate();
    } else {
      this._applyDraw(action);
    }
  }

  /**
   * A host change settled the drag under way and the pointer is still down: begin
   * a new gesture of the same kind, on the marks as the sync left them, with the
   * same selection. It starts from where the pointer was at the settle (the last
   * point seen), so nothing jumps and the marks follow the pointer's motion from
   * here on. Returns false when the drag ends instead: the dragged marks are
   * gone, or another gesture holds the lock.
   */
  private _resumeDrag(): boolean {
    const kind = this._resume;
    this._resume = null;
    if (kind === null) return true;
    const select = this._select();
    if (!select.resumeDrag(this._lastPoint, this._context())) {
      this._dropPress();
      return false;
    }
    const g = this.document.beginGesture(this.pageId, { kind });
    if (!g) {
      select.onCancel();
      this._dropPress();
      return false;
    }
    this._gesture = g;
    return true;
  }

  /** The drag ends here: the pointer may stay down, but nothing follows from it. */
  private _dropPress(): void {
    this._pressed = false;
    this._pressTool = null;
    this._mouse.cancel();
    this._refreshVertexHover();
    this._invalidate();
  }

  private _onEnd(): void {
    if (!this._pressed || !this._pressTool) return;
    const tool = this._pressTool;
    const controller = this._controllers[tool];
    this._pressed = false;
    this._pressTool = null;
    const settledKind = this._resume;
    this._resume = null;
    if (!controller) return;
    if (tool === "select" && settledKind === "vertex") {
      // A host sync settled a vertex drag and the pointer lifts with no move after it: if the
      // host removed the polygon, vertex editing has nothing to edit (no dangling id).
      const select = this._select();
      const editing = select.getVertexEditState();
      if (editing && !this.document.getPageShapes(this.pageId).some((s) => s.id === editing.shapeId)) {
        select.reset();
        this._invalidate();
        return;
      }
    }
    const action = controller.onEnd();

    if (tool === "select") {
      this._commitSelectGesture(action.updateShapes);
      // a host sync settled a vertex drag and the release commits nothing: the hover is of the old points
      this._refreshVertexHover();
      return;
    }
    this._applyDraw(action);
    const g = this._gesture;
    if (g?.active && !g.multiClick) {
      // a draw too small to keep
      this._endOwnGesture(() => g.cancel());
      this._gesture = null;
      this._preview = null;
      this._invalidate();
    }
  }

  /** End of a move, resize or vertex drag: one transaction with the final shapes. */
  private _commitSelectGesture(updates: DrawShape[] | undefined): void {
    const g = this._gesture;
    this._gesture = null;
    if (!g?.active) {
      this._invalidate();
      return;
    }
    if (!updates || updates.length === 0 || this.document.readOnly) {
      this._endOwnGesture(() => g.cancel());
      this._invalidate();
      return;
    }
    const { getShape } = this._context();
    const finals = this._constrain(updates).map((s) => this.readShapeText(s, getShape(s.id)));
    this._endOwnGesture(() => {
      g.setPreview(finals);
      g.commit({ select: "keep" });
    });
    this._invalidate();
  }

  private _onHover(point: Point, mods: DrawModifiers): void {
    this._lastPoint = point;
    this._hoverStale = false;
    const tool = this._toolNow();
    const controller = this._controllers[tool];
    if (!controller) return;
    // a pointer that hovers (a mouse, a pen in the air) is where the cursor is, not the last tap
    if (controller instanceof PagePolygonController) controller.tapCursor = false;
    const action = controller.onMove(point, mods);
    if (tool === "select") {
      if (this._select().isVertexEditing()) this._invalidate();
      return;
    }
    if (action.preview !== undefined || action.clearPreview || action.addShape) {
      this._applyDraw(action);
    }
  }

  private _onDblClick(point: Point, mods: DrawModifiers): void {
    this._lastPoint = point;
    const tool = this._toolNow();
    const controller = this._controllers[tool];
    if (!controller?.onDblClick) return;
    const action = controller.onDblClick(point, mods, this._context());
    if (tool === "select") {
      this._hoverStale = false;
      if (action.setSelection) this.document.select(action.setSelection, { origin: "user" });
      this._polyKey = this._vertexPointsKey();
      this._invalidate();
      return;
    }
    this._applyDraw(action);
  }
}

/**
 * Show one page of a document on a canvas: draws its marks, hit-tests and
 * handles pointer input for it. Destroying the view leaves the document as is.
 */
export function createPageView(
  doc: DocumentCore,
  pageId: PageIdInput,
  canvas: HTMLCanvasElement,
  options?: PageViewOptions
): PageView {
  return new PageView(doc, pageId, canvas, options);
}
