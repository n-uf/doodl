/**
 * PageView: one page of an AnnotationDocument, drawn on one canvas.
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
 * polygon closes); text under the committed marks is extracted then, never
 * on each pointer move.
 */

import {
  defaultColorForAnimation,
  defaultDurationForAnimation,
  getActivationLayerRenderer,
  type ActivationAnimationType,
} from "./effects/activation-animation";
import {
  planPing,
  REDUCED_MOTION_HOLD_MS,
  resolveReducedMotion,
  type PingTarget,
} from "./effects/ping-plan";
import {
  emitDocumentShapeClick,
  type AnnotationDocument,
} from "./document/annotation-document";
import {
  toPageId,
  type DocShape,
  type DocumentGesture,
  type DocumentPingOptions,
  type PageId,
  type PageIdInput,
  type PageSize,
} from "./document/types";
import { RenderDriver } from "./drivers/render-driver";
import type { PingEffect } from "./drivers/render-driver";
import {
  getDocumentTextSelection,
  type TextSelectionSurface,
  type TextSelectionSurfaceOptions,
} from "./drivers/document-text-selection";
import type { SelectionDriverOptions } from "./drivers/selection-driver";
import { SpatialIndex } from "./drivers/utils";
import {
  createHighlightController,
  createSelectController,
  createTextController,
  createTextHighlightController,
  EllipseController,
  enforceShapeBounds,
  extractShapeText,
  filterSelectableShapes,
  findTopmostShapeAtPoint,
  FreehandController,
  getShapeBounds,
  isPointInShape,
  PolygonController,
  RectController,
  shapeWantsCapturedText,
  sortShapesByBehavior,
  type ShapeEditState,
} from "./shapes";
import type {
  ControllerAction,
  ControllerContext,
  DrawingController,
} from "./shapes/common/controllers";
import { generateShapeId } from "./shapes/common/registry";
import type { SelectController } from "./shapes/select/controller";
import {
  createTextHighlightShape,
  DEFAULT_TEXT_HIGHLIGHT_STYLE,
  markTextStale,
  mergeWithExistingHighlights,
  refreshHighlightText,
  subtractFromExistingHighlights,
  type HighlightTextContext,
  type TextHighlightShape,
} from "./shapes/text-highlight";
import { deepEqual } from "./document/document-history";
import type {
  Bounds,
  DoodlPerformanceConfig,
  DrawModifiers,
  DrawShape,
  DrawTool,
  Point,
  ShapeStyle,
} from "./types";
import {
  createPerformanceConfig,
  isClickable,
  isSelectable,
  TOOL_CONFIGS,
} from "./types";
import type { BoundsPolicy } from "./types/bounds-policy";

// =============================================================================
// OPTIONS
// =============================================================================

export interface PageViewOptions {
  /** Canvas CSS pixels per page unit (default 1). */
  scale?: number;
  /** The page's text layer: text-highlight tools and text capture on commit. */
  textLayer?: HTMLElement | null;
  /** Canvas background (default "transparent"). */
  backgroundColor?: string;
  /** Rendering quality (DPR handling, smoothing, pixel snapping, GPU context). */
  performanceConfig?: DoodlPerformanceConfig;
  /** Text selection driver options (text-highlight tools). */
  selectionOptions?: Omit<SelectionDriverOptions, "scale">;
  /** Merge a new text highlight with the ones it overlaps (default true). */
  mergeHighlights?: boolean;
  /** Clamp pointer input to the page (default true). */
  clampInput?: boolean;
  /** Marks that leave the page: "constrain" (default), "reject" or "allow". */
  boundsPolicy?: BoundsPolicy;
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
}

// =============================================================================
// REGISTRY (for the input binder)
// =============================================================================

const VIEWS = new WeakMap<AnnotationDocument, Set<PageView>>();

/** Page views currently attached to a document (internal: the input binder uses it). */
export function getPageViews(doc: AnnotationDocument): PageView[] {
  return [...(VIEWS.get(doc) ?? [])];
}

// =============================================================================
// HELPERS
// =============================================================================

/** Max CSS-pixel pointer movement between press and release to count as a plain click. */
const CLICK_DRAG_THRESHOLD_PX = 4;

const TEXT_SELECTION_TOOLS: ReadonlySet<DrawTool> = new Set([
  "text-highlight",
  "text-unhighlight",
]);

type PointerLike = MouseEvent & {
  pointerId?: number;
  isPrimary?: boolean;
};

function modifiersOf(e: MouseEvent): DrawModifiers {
  return { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey };
}

/** Whether the layer holds any text at all (an unrendered layer holds none). */
function layerHasText(layer: HTMLElement): boolean {
  return (layer.textContent ?? "").trim().length > 0;
}

/** Same shape apart from its text fields (text did not need re-deriving). */
function sameGeometry(a: DrawShape, b: DrawShape): boolean {
  const { text: _ta, textStale: _sa, ...ra } = a as DrawShape & { textStale?: boolean };
  const { text: _tb, textStale: _sb, ...rb } = b as DrawShape & { textStale?: boolean };
  return deepEqual(ra, rb);
}

// =============================================================================
// PAGE VIEW
// =============================================================================

export class PageView implements TextSelectionSurface {
  readonly document: AnnotationDocument;
  readonly pageId: PageId;
  readonly canvas: HTMLCanvasElement;

  private _scale: number;
  private _textLayer: HTMLElement | null = null;
  private _render: RenderDriver;
  /** The document's text-selection driver, while this view has a text layer. */
  private _textSelection: ReturnType<typeof getDocumentTextSelection> | null = null;
  private _selectionOptions: Omit<SelectionDriverOptions, "scale">;
  private _controllers: Record<DrawTool, DrawingController<DrawShape>>;
  private _mergeHighlights: boolean;
  private _clamp: boolean;
  private _boundsPolicy: BoundsPolicy;
  private _syncPageSize: boolean;
  private _enablePing: boolean;
  private _defaultActivationAnimation: ActivationAnimationType;
  private _pings = new Map<string, PingEffect>();
  private _pingRunSeq = 0;

  /** Draw-tool preview (rubber band, polygon in progress, text selection). */
  private _preview: DrawShape | null = null;
  /** The document gesture this view started, while it runs. */
  private _gesture: DocumentGesture | null = null;
  /** Set while this view ends its own gesture (its gestureChange is expected). */
  private _ending = false;
  /** Style of the draw gesture (the polygon candidate is built with it). */
  private _drawStyle: ShapeStyle | null = null;
  private _polygonId: string | null = null;

  /** The pressed pointer, and the tool it pressed with. */
  private _pressId: number | null = null;
  private _pressTool: DrawTool | null = null;
  private _pressOrigin: { clientX: number; clientY: number } | null = null;
  private _pressDragged = false;
  private _pendingBackdropClick: {
    shapeId: string;
    modifiers: DrawModifiers;
  } | null = null;
  private _captured = false;
  private _hoverPointer = false;

  private _index: SpatialIndex<DrawShape>;
  private _indexVersion = -1;
  private _renderCache: {
    base: readonly DocShape[];
    working: readonly DocShape[] | null;
    list: DrawShape[];
  } | null = null;
  private _selectionCache: { sel: unknown; set: Set<string> } | null = null;

  private _unsubscribe: (() => void)[] = [];
  private _destroyed = false;

  constructor(
    doc: AnnotationDocument,
    pageId: PageIdInput,
    canvas: HTMLCanvasElement,
    options: PageViewOptions = {}
  ) {
    this.document = doc;
    this.pageId = toPageId(pageId);
    this.canvas = canvas;
    this._scale = options.scale ?? 1;
    this._selectionOptions = options.selectionOptions ?? {};
    this._mergeHighlights = options.mergeHighlights ?? true;
    this._clamp = options.clampInput ?? true;
    this._boundsPolicy = options.boundsPolicy ?? "constrain";
    this._enablePing = options.enablePing ?? true;
    this._defaultActivationAnimation = options.defaultActivationAnimation ?? "ping";
    this._syncPageSize = options.syncPageSize ?? !doc.getPageInfo(this.pageId);

    this._controllers = {
      select: createSelectController(),
      rect: new RectController(),
      ellipse: new EllipseController(),
      polygon: new PolygonController(),
      freehand: new FreehandController(),
      highlight: createHighlightController(),
      text: createTextController(),
      "text-highlight": createTextHighlightController(),
      "text-unhighlight": createTextHighlightController(),
    };

    const perf = createPerformanceConfig(options.performanceConfig);
    this._render = new RenderDriver(
      canvas,
      {
        getShapes: () => this._shapesForRender(),
        getSelectedIds: () => this._selectedOnPage(),
        getPreviewShape: () => this._preview,
        getEditState: () => this._editState(),
        getPingEffects: () => this._activePings(),
        isReadOnly: () => this.document.readOnly,
      },
      {
        backgroundColor: options.backgroundColor ?? "transparent",
        scale: this._scale,
        useDirtyRects: perf.useDirtyRects,
        rendering: perf.rendering,
      }
    );
    this._index = new SpatialIndex<DrawShape>((s) => getShapeBounds(s), {
      cellSize: 100,
    });
    this._syncPage();

    canvas.addEventListener("pointerdown", this._onPointerDown);
    canvas.addEventListener("pointermove", this._onHover);
    canvas.addEventListener("pointerleave", this._onPointerLeave);
    canvas.addEventListener("mouseleave", this._onPointerLeave);
    canvas.addEventListener("dblclick", this._onDblClick);

    this._unsubscribe.push(
      doc.on("toolChange", () => this._onToolChange()),
      doc.on("readOnlyChange", () => this._onReadOnlyChange()),
      doc.on("gestureChange", () => this._onGestureChange()),
      doc.attachView(this.pageId, {
        invalidate: () => this._invalidate(),
        ping: (id, o) => this._playPing(id, o),
      })
    );

    if (options.textLayer) this.setTextLayer(options.textLayer);
    this._updateCursor();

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
    if (this._hoverPointer) this._updateCursor();
    this._destroyed = true;
    this.canvas.removeEventListener("pointerdown", this._onPointerDown);
    this.canvas.removeEventListener("pointermove", this._onHover);
    this.canvas.removeEventListener("pointerleave", this._onPointerLeave);
    this.canvas.removeEventListener("mouseleave", this._onPointerLeave);
    this.canvas.removeEventListener("dblclick", this._onDblClick);
    for (const off of this._unsubscribe) off();
    this._unsubscribe = [];
    this._textSelection?.unregister(this);
    this._textSelection = null;
    this._render.destroy();
    VIEWS.get(this.document)?.delete(this);
  }

  getScale(): number {
    return this._scale;
  }

  /** Canvas CSS pixels per page unit. Marks keep their page coordinates. */
  setScale(scale: number): void {
    this._scale = scale;
    this._render.setScale(scale);
    this._syncPage();
  }

  /** Canvas size in CSS pixels (the buffer follows devicePixelRatio). */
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
    return { width: d.width / this._scale, height: d.height / this._scale };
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
    this._clamp = clamp;
  }

  setBoundsPolicy(policy: BoundsPolicy): void {
    this._boundsPolicy = policy;
  }

  getBoundsPolicy(): BoundsPolicy {
    return this._boundsPolicy;
  }

  /** Request a redraw. */
  render(): void {
    this._invalidate();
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
  // TEXT LAYER
  // ===========================================================================

  /** Set or clear the text layer (text-highlight tools, text capture on commit). */
  setTextLayer(textLayer: HTMLElement | null): void {
    this._textSelection?.unregister(this);
    this._textSelection = null;
    this._textLayer = textLayer;
    if (textLayer) {
      // The document's one text-selection driver takes this page in (when the
      // tool is a text tool and the document is editable).
      this._textSelection = getDocumentTextSelection(this.document);
      this._textSelection.register(this);
    }
  }

  getTextLayer(): HTMLElement | null {
    return this._textLayer;
  }

  private _textContext(): HighlightTextContext | undefined {
    return this._textLayer ? { textLayer: this._textLayer, scale: this._scale } : undefined;
  }

  /** Text selection options for the document's text-selection driver. @internal */
  getTextSelectionOptions(): TextSelectionSurfaceOptions {
    return { mergeHighlights: this._mergeHighlights, ...this._selectionOptions };
  }

  /**
   * Show the live preview of a text selection on this page (rects in page
   * units), or clear it with null. Called by the document's text-selection driver.
   * @internal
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
   * overlaps). Text is re-derived from the text layer when there is one.
   * The document's text-selection driver calls this (once per page, inside one
   * transaction when a selection crosses pages, with a shared `groupId` for
   * highlights); hosts that own text selection may call it too. `rects` are in
   * page units. Inside a `doc.transact` the change joins that transaction.
   */
  applyTextSelection(
    rects: Bounds[],
    text: string,
    info: { textStale?: boolean; groupId?: string } = {}
  ): void {
    if (rects.length > 0) {
      this._commitTextSelection(rects, text, info.textStale === true, info.groupId);
    }
  }

  private _commitTextSelection(
    rects: Bounds[],
    text: string,
    textStale: boolean,
    groupId?: string
  ): void {
    const doc = this.document;
    if (doc.readOnly) return;
    const pid = this.pageId;
    const textContext = this._textContext();

    if (doc.tool === "text-unhighlight") {
      const existing = this._pageHighlights();
      if (existing.length === 0) return;
      const result = subtractFromExistingHighlights(rects, existing, { textContext });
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

    let shape = createTextHighlightShape(
      rects,
      text,
      DEFAULT_TEXT_HIGHLIGHT_STYLE,
      undefined,
      groupId
    );
    if (textStale) shape = markTextStale(shape);
    let mergedIds: string[] = [];
    if (this._mergeHighlights) {
      const existing = this._pageHighlights();
      if (existing.length > 0) {
        const result = mergeWithExistingHighlights(shape, existing, { textContext });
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
   * The text a committed mark should carry. Runs once per commit, only for
   * marks whose geometry changed. Never wipes stored text because the layer
   * has nothing rendered yet (triage #14).
   */
  private _withText(shape: DrawShape, before: DrawShape | undefined): DrawShape {
    if (before && sameGeometry(before, shape)) return shape;
    const layer = this._textLayer;

    if (shape.type === "text-highlight") {
      const hl = shape as TextHighlightShape;
      if (!layer) return markTextStale(hl);
      // Re-derived text clears textStale; nothing derivable keeps the text, stale.
      return refreshHighlightText(hl, this._textContext());
    }

    if (!layer || !shapeWantsCapturedText(shape)) return shape;
    let extracted;
    try {
      extracted = extractShapeText(shape, { textLayer: layer, scale: this._scale });
    } catch {
      return shape;
    }
    if (extracted.source !== "dom-intersection") return shape;
    if (extracted.content === "" && (shape.text ?? "") !== "" && !layerHasText(layer)) {
      return shape;
    }
    const { textStale: _stale, ...rest } = shape as DrawShape & { textStale?: boolean };
    return { ...rest, text: extracted.content } as DrawShape;
  }

  // ===========================================================================
  // HIT TESTING
  // ===========================================================================

  private _ensureIndex(): readonly DocShape[] {
    const shapes = this.document.getPageShapes(this.pageId);
    const version = this.document.getPageVersion(this.pageId);
    if (version !== this._indexVersion) {
      this._index.rebuild(shapes as DocShape[]);
      this._indexVersion = version;
    }
    return shapes;
  }

  /** Topmost selectable mark of this page at a point (page units). */
  hitTest(point: Point): DocShape | null {
    const shapes = this._ensureIndex();
    const selectable = filterSelectableShapes(shapes as DocShape[]);
    if (this._index.size === 0) return findTopmostShapeAtPoint(point, selectable);
    const candidates = this._index.queryPoint(point);
    if (candidates.length === 0) return null;
    const ids = new Set(candidates.map((c) => c.id));
    for (let i = selectable.length - 1; i >= 0; i--) {
      const shape = selectable[i]!;
      if (ids.has(shape.id) && isPointInShape(point, shape)) return shape;
    }
    return null;
  }

  /** Topmost clickable non-selectable mark of this page at a point (page units). */
  private _hitTestClickableBackdrop(point: Point): DocShape | null {
    const shapes = this._ensureIndex();
    const clickable = (shapes as DocShape[]).filter(
      (s) => !isSelectable(s.behavior) && isClickable(s.behavior)
    );
    if (clickable.length === 0) return null;
    const ordered = sortShapesByBehavior(clickable);
    if (this._index.size === 0) return findTopmostShapeAtPoint(point, ordered);
    const candidates = this._index.queryPoint(point);
    if (candidates.length === 0) return null;
    const ids = new Set(candidates.map((c) => c.id));
    for (let i = ordered.length - 1; i >= 0; i--) {
      const shape = ordered[i]!;
      if (ids.has(shape.id) && isPointInShape(point, shape)) return shape;
    }
    return null;
  }

  /** Whether a resize/vertex handle or selectable mark claims this point in select mode. */
  private _isOverInteractiveSelectTarget(point: Point): boolean {
    const select = this._select();
    if (select.isVertexEditing()) return true;
    if (
      !this.document.readOnly &&
      select.hitTestResizeHandle(point, this._context()) !== null
    ) {
      return true;
    }
    return this.hitTest(point) !== null;
  }

  // ===========================================================================
  // RENDER STATE
  // ===========================================================================

  private _invalidate(): void {
    if (this._destroyed) return;
    this._render.forceFullRedraw();
    this._render.requestRender();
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

  private _editState(): ShapeEditState | null {
    const vertex = this._select().getVertexEditState();
    return vertex ? { shapeId: vertex.shapeId, mode: "vertex", data: vertex } : null;
  }

  // ===========================================================================
  // PING
  // ===========================================================================

  /**
   * Play a ping over a mark of this page, or over several marks as one run
   * (no-op when pings are off). Ids that are not on this page are skipped.
   */
  ping(target: string | readonly string[], options?: DocumentPingOptions): void {
    this._playPing(target, options);
  }

  private _playPing(
    target: string | readonly string[],
    options?: DocumentPingOptions
  ): void {
    if (!this._enablePing) return;

    const onPage = this.document.getPageShapes(this.pageId);
    const targets: PingTarget[] = [];
    for (const id of typeof target === "string" ? [target] : new Set(target)) {
      const shape = onPage.find((s) => s.id === id);
      if (shape) targets.push({ id, bounds: getShapeBounds(shape) });
    }
    if (targets.length === 0) return;

    const type = (options?.type ?? this._defaultActivationAnimation) as ActivationAnimationType;
    const reduced = resolveReducedMotion(options?.reducedMotion);
    const given =
      options?.duration !== undefined &&
      Number.isFinite(options.duration) &&
      options.duration > 0
        ? options.duration
        : undefined;
    // Reduced motion holds an outline for the duration, not the preset's own.
    const duration =
      given ??
      (reduced ? REDUCED_MOTION_HOLD_MS : defaultDurationForAnimation(type));
    const color = options?.color ?? defaultColorForAnimation(type);

    const plan = planPing(targets, {
      timing: options?.timing,
      stagger: options?.stagger,
      order: options?.order,
      reducedMotion: reduced,
    });
    const startTime = performance.now();
    const lastDelay = plan.reduce((m, p) => Math.max(m, p.delay), 0);
    // Shapes of one run share one layer pass (the spotlight's dim).
    const run = !reduced && getActivationLayerRenderer(type)
      ? { id: ++this._pingRunSeq, startTime, duration: duration + lastDelay }
      : undefined;

    for (const item of plan) {
      this._pings.set(item.id, {
        shapeId: item.id,
        startTime: startTime + item.delay,
        duration,
        color,
        fill: options?.fill,
        type,
        quiet: item.quiet || undefined,
        reduced: reduced || undefined,
        run,
      });
    }
    this._invalidate();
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
      // A run's shapes stay until the whole run ends (a shared dim layer
      // needs every shape's cut-out to the last frame).
      const span = effect.run ?? effect;
      if (now - span.startTime >= span.duration) this._pings.delete(id);
      else active.push(effect);
    }
    return active;
  }

  // ===========================================================================
  // DOCUMENT EVENTS
  // ===========================================================================

  private _onToolChange(): void {
    this.cancel();
    this._updateCursor();
  }

  private _onReadOnlyChange(): void {
    this.cancel();
    this._updateCursor();
  }

  /** The document ended this view's gesture (Escape, tool change, another page's press). */
  private _onGestureChange(): void {
    const g = this._gesture;
    if (!g || this._ending || g.active) return;
    this._gesture = null;
    this.cancel();
  }

  private _updateCursor(): void {
    const config = TOOL_CONFIGS[this._toolNow()];
    this.canvas.style.cursor = config?.cursor ?? "default";
    this._hoverPointer = false;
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
   * A key the document binder offers this view first (vertex deletion while
   * editing a polygon). Returns true when the view used it.
   */
  handleKey(key: string, modifiers: DrawModifiers): boolean {
    if (this.document.readOnly) return false;
    const select = this._select();
    if (!select.isVertexEditing()) return false;
    const action = select.onKeyDown(key, modifiers, this._context());
    const updates = action.updateShapes;
    if (!updates || updates.length === 0) return false;
    const pid = this.pageId;
    this.document.transact(
      "Edit",
      (tx) => {
        for (const s of updates) tx.update(this._withText(s, tx.get(s.id, pid)), pid);
      },
      { origin: "user" }
    );
    this._invalidate();
    return true;
  }

  private _select(): SelectController {
    return this._controllers.select as SelectController;
  }

  private _context(): ControllerContext<DrawShape> {
    const pid = this.pageId;
    const shapes = [...this.document.getPageShapes(pid)] as DrawShape[];
    const selectedIds = [...(this.document.getSelection().byPage.get(pid) ?? [])];
    return {
      shapes,
      selectedIds,
      getShape: (id) => this.document.getPageShapes(pid).find((s) => s.id === id),
      findShapeAtPoint: (p) => this.hitTest(p),
    };
  }

  private _toPage(e: MouseEvent): Point {
    const rect = this.canvas.getBoundingClientRect();
    let x = (e.clientX - rect.left) / this._scale;
    let y = (e.clientY - rect.top) / this._scale;
    if (this._clamp) {
      const size = this.getPageSize();
      x = Math.max(0, Math.min(size.width, x));
      y = Math.max(0, Math.min(size.height, y));
    }
    return { x, y };
  }

  private _toolNow(): DrawTool {
    return this.document.readOnly ? "select" : this.document.tool;
  }

  private _styleFor(tool: DrawTool): ShapeStyle {
    return TOOL_CONFIGS[tool]?.styleOverride ?? this.document.style;
  }

  private _onPointerDown = (event: Event): void => {
    const e = event as PointerLike;
    if (e.isPrimary === false || e.button !== 0 || this._pressId !== null) return;
    const doc = this.document;
    const tool = this._toolNow();
    const controller = this._controllers[tool];
    if (!controller) return;
    const point = this._toPage(e);
    const mods = modifiersOf(e);
    const style = this._styleFor(tool);
    const pointerId = e.pointerId ?? 1;

    if (TEXT_SELECTION_TOOLS.has(tool)) {
      // The selection driver owns text selection; the controller only passes through.
      controller.onStart(point, style, mods, this._context());
      doc.setActivePage(this.pageId);
      return;
    }

    if (tool === "select") {
      const wasVertexEditing = this._select().isVertexEditing();
      this._selectDown(point, mods, style, pointerId);
      this._beginPress(e, tool);
      if (
        !wasVertexEditing &&
        this._gesture === null &&
        this.hitTest(point) === null &&
        !mods.shift &&
        !mods.ctrl &&
        !mods.alt
      ) {
        const backdropHit = this._hitTestClickableBackdrop(point);
        if (backdropHit) {
          this._pendingBackdropClick = { shapeId: backdropHit.id, modifiers: mods };
        }
      }
      return;
    }

    // Draw tools: one gesture per draw; a polygon keeps its gesture across clicks.
    let g = this._gesture;
    if (!g || !g.active) {
      g = doc.beginGesture(this.pageId, {
        kind: "draw",
        multiClick: tool === "polygon",
        pointerId,
      });
      if (!g) return;
      this._gesture = g;
      this._drawStyle = style;
      this._polygonId = tool === "polygon" ? generateShapeId() : null;
    }
    this._applyDraw(controller.onStart(point, style, mods, this._context()), true);
    if (this._gesture) this._beginPress(e, tool);
  };

  private _selectDown(
    point: Point,
    mods: DrawModifiers,
    style: ShapeStyle,
    pointerId: number
  ): void {
    const doc = this.document;
    const select = this._select();
    const action = select.onStart(point, style, mods, this._context());
    this._applySelection(action);
    if (doc.readOnly) return;

    const vertex = select.getVertexEditState();
    const kind = select.isTransforming()
      ? select.getTransformType() === "translate"
        ? "move"
        : "resize"
      : vertex && vertex.draggingVertexIndex !== null
        ? "vertex"
        : null;
    if (!kind) return;
    const g = doc.beginGesture(this.pageId, { kind, pointerId });
    if (!g) {
      select.onCancel();
      return;
    }
    this._gesture = g;
    if (action.updateShapes) this._previewUpdates(action.updateShapes);
  }

  private _applySelection(action: ControllerAction<DrawShape>): void {
    const doc = this.document;
    if (action.selectionClick) {
      const { id, shift } = action.selectionClick;
      doc.click(
        id === null ? { kind: "paper", pageId: this.pageId } : { kind: "shape", id },
        { shift }
      );
    } else if (action.setSelection) {
      doc.select(action.setSelection, { origin: "user" });
    } else {
      doc.setActivePage(this.pageId);
    }
  }

  /** Clamp working copies to the page and show them (no history, no shapesChange). */
  private _previewUpdates(updates: DrawShape[]): void {
    const g = this._gesture;
    if (!g?.active) return;
    g.setPreview(this._constrain(updates));
  }

  private _constrain(shapes: DrawShape[]): DrawShape[] {
    const size = this.getPageSize();
    const out: DrawShape[] = [];
    for (const shape of shapes) {
      const result = enforceShapeBounds(shape, size, this._boundsPolicy);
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
    g.setPreview([this._withText(candidate, undefined)]);
  }

  private _commitDraw(shape: DrawShape): void {
    const g = this._gesture;
    this._preview = null;
    if (!g?.active) return;
    const result = enforceShapeBounds(shape, this.getPageSize(), this._boundsPolicy);
    if (result.status === "rejected") {
      console.warn("[Doodl] Shape rejected:", result.reason);
      this._endOwnGesture(() => g.cancel());
    } else {
      const final = this._withText(result.shape, undefined);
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

  // --- press tracking (pointer capture, with window listeners as the fallback) ---

  private _clearPressTracking(): void {
    this._pressOrigin = null;
    this._pressDragged = false;
    this._pendingBackdropClick = null;
  }

  private _beginPress(e: PointerLike, tool: DrawTool): void {
    this._pressId = e.pointerId ?? 1;
    this._pressTool = tool;
    this._pressOrigin = { clientX: e.clientX, clientY: e.clientY };
    this._pressDragged = false;
    this._pendingBackdropClick = null;
    this._captured = false;
    if (e.pointerId !== undefined && typeof this.canvas.setPointerCapture === "function") {
      try {
        this.canvas.setPointerCapture(e.pointerId);
        this._captured = true;
      } catch {
        this._captured = false;
      }
    }
    window.addEventListener("pointermove", this._onPressMove);
    window.addEventListener("pointerup", this._onPressUp);
    window.addEventListener("pointercancel", this._onPressCancel);
  }

  private _endPress(): void {
    this._clearPressTracking();
    if (this._pressId === null) return;
    if (this._captured && typeof this.canvas.releasePointerCapture === "function") {
      try {
        this.canvas.releasePointerCapture(this._pressId);
      } catch {
        // already released
      }
    }
    this._pressId = null;
    this._pressTool = null;
    this._captured = false;
    window.removeEventListener("pointermove", this._onPressMove);
    window.removeEventListener("pointerup", this._onPressUp);
    window.removeEventListener("pointercancel", this._onPressCancel);
  }

  private _isPress(e: PointerLike): boolean {
    return this._pressId !== null && (e.pointerId ?? 1) === this._pressId;
  }

  private _onPressMove = (event: Event): void => {
    const e = event as PointerLike;
    if (!this._isPress(e) || !this._pressTool) return;
    if (
      !this._pressDragged &&
      this._pressOrigin !== null &&
      Math.hypot(
        e.clientX - this._pressOrigin.clientX,
        e.clientY - this._pressOrigin.clientY
      ) > CLICK_DRAG_THRESHOLD_PX
    ) {
      this._pressDragged = true;
    }
    const point = this._toPage(e);
    const mods = modifiersOf(e);
    const controller = this._controllers[this._pressTool];
    if (!controller) return;
    const action = controller.onMove(point, mods);
    if (this._pressTool === "select") {
      if (action.updateShapes) this._previewUpdates(action.updateShapes);
      this._invalidate();
    } else {
      this._applyDraw(action);
    }
  };

  private _onPressUp = (event: Event): void => {
    const e = event as PointerLike;
    if (!this._isPress(e) || !this._pressTool) return;
    const tool = this._pressTool;
    const controller = this._controllers[tool];
    const pressOrigin = this._pressOrigin;
    const dragged =
      this._pressDragged ||
      (pressOrigin !== null &&
        Math.hypot(
          e.clientX - pressOrigin.clientX,
          e.clientY - pressOrigin.clientY
        ) > CLICK_DRAG_THRESHOLD_PX);
    const pending = this._pendingBackdropClick;
    this._endPress();
    if (!controller) return;
    const action = controller.onEnd();

    if (tool === "select") {
      this._commitSelectGesture(action.updateShapes);
      if (this._toolNow() === "select" && !dragged && pending !== null) {
        const upPoint = this._toPage(e);
        if (this.hitTest(upPoint) === null) {
          const hit = this._hitTestClickableBackdrop(upPoint);
          if (hit && hit.id === pending.shapeId) {
            emitDocumentShapeClick(this.document, {
              id: hit.id,
              pageId: this.pageId,
              shape: hit,
              point: upPoint,
              bounds: getShapeBounds(hit),
              modifiers: pending.modifiers,
            });
          }
        }
      }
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
  };

  private _onPressCancel = (event: Event): void => {
    const e = event as PointerLike;
    if (!this._isPress(e)) return;
    const g = this._gesture;
    if (g?.multiClick) {
      this._endPress();
      return;
    }
    this.cancel();
  };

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
    const pid = this.pageId;
    const finals = this._constrain(updates).map((s) =>
      this._withText(s, this.document.getPageShapes(pid).find((o) => o.id === s.id))
    );
    this._endOwnGesture(() => {
      g.setPreview(finals);
      g.commit({ select: "keep" });
    });
    this._invalidate();
  }

  private _onHover = (event: Event): void => {
    const e = event as PointerLike;
    if (this._pressId !== null) return;
    const tool = this._toolNow();
    const controller = this._controllers[tool];
    if (!controller) return;
    const point = this._toPage(e);
    const action = controller.onMove(point, modifiersOf(e));
    if (tool === "select") {
      if (this._select().isVertexEditing()) this._invalidate();
      const showPointer =
        this._gesture === null &&
        !this._isOverInteractiveSelectTarget(point) &&
        this._hitTestClickableBackdrop(point) !== null;
      if (showPointer) {
        this.canvas.style.cursor = "pointer";
        this._hoverPointer = true;
      } else if (this._hoverPointer) {
        this._updateCursor();
      }
      return;
    }
    if (action.preview !== undefined || action.clearPreview || action.addShape) {
      this._applyDraw(action);
    }
  };

  private _onPointerLeave = (): void => {
    if (this._hoverPointer) this._updateCursor();
  };

  private _onDblClick = (event: Event): void => {
    const e = event as MouseEvent;
    const tool = this._toolNow();
    const controller = this._controllers[tool];
    if (!controller?.onDblClick) return;
    const point = this._toPage(e);
    const action = controller.onDblClick(point, modifiersOf(e), this._context());
    if (tool === "select") {
      if (action.setSelection) this.document.select(action.setSelection, { origin: "user" });
      this._invalidate();
      return;
    }
    this._applyDraw(action);
  };
}

/**
 * Show one page of a document on a canvas: draws its marks, hit-tests and
 * handles pointer input for it. Destroying the view leaves the document as is.
 */
export function createPageView(
  doc: AnnotationDocument,
  pageId: PageIdInput,
  canvas: HTMLCanvasElement,
  options?: PageViewOptions
): PageView {
  return new PageView(doc, pageId, canvas, options);
}
