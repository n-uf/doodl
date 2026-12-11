/**
 * PageAnnotationController - one page of a document, for hosts that drive it by code.
 *
 * Two shapes, one API:
 * - With `document` (and a `pageId`) the controller is a facade over a page view
 *   of that shared `AnnotationDocument`: marks, selection, tool, style and history
 *   live in the document, so attaching, detaching and resizing never lose them.
 *   `getSelectedIds` returns this page's share of the document selection, `select`
 *   replaces the document selection, and `undo`/`redo`/`canUndo`/`canRedo` go
 *   through the document history.
 * - Without it the controller builds a standalone `Doodl` (a private one-page
 *   document, keys on `window`), as before.
 *
 * Shapes are always in page coordinates (native units): the page view works in
 * page units, so no transform is needed.
 */

import {
  createDoodl,
  createPageView,
  DEFAULT_SHAPE_STYLE,
  toPageId,
  type ActivationAnimationType,
  type AnnotationDocument,
  type Doodl,
  type DrawShape,
  type DrawTool,
  type PageId,
  type PageView,
  type PingOptions,
  type ShapeStyle,
} from "@n-uf/doodl";
import { untagShapes } from "./document-annotation/shape-utils";
import type {
  PageAnnotationControllerOptions,
  PageAnnotationEventName,
  PageAnnotationEvents,
} from "./types";

type EventCallback<T extends PageAnnotationEventName> = PageAnnotationEvents[T];

/** Page id of the private one-page document a standalone controller builds. */
const STANDALONE_PAGE: PageId = "main";

export class PageAnnotationController {
  // Standalone engine (no shared document)
  private _doodl: Doodl | null = null;
  // Page view (shared document)
  private _view: PageView | null = null;
  // The document this page belongs to: the shared one, or the standalone engine's own
  private _doc: AnnotationDocument | null;
  private readonly _shared: boolean;
  private readonly _pageId: PageId;
  private _offDocument: (() => void)[] = [];
  private _lastSelection: readonly string[] = [];

  private _canvas: HTMLCanvasElement | null = null;
  private _textLayer: HTMLElement | null = null;

  // Page dimensions (in native units; the host may re-measure the page)
  private _pageWidth: number;
  private _pageHeight: number;

  // Current scale
  private _scale: number;

  // Standalone only: the marks as last known (a shared document holds them itself)
  private _pageShapes: DrawShape[] = [];

  // Tool and style (standalone: the initial values handed to the engine)
  private _tool: DrawTool;
  private _style: ShapeStyle;

  // Options
  private _mergeHighlights: boolean;
  private _selectionOptions: PageAnnotationControllerOptions["selectionOptions"];
  private _readOnly: boolean;
  private _enablePing: boolean;
  private _defaultActivationAnimation: ActivationAnimationType;

  // Flag to prevent feedback loops during the controller's own syncs
  private _isTransforming = false;

  // Event listeners
  private _listeners = new Map<
    PageAnnotationEventName,
    Set<EventCallback<PageAnnotationEventName>>
  >();

  constructor(options: PageAnnotationControllerOptions) {
    this._pageWidth = options.pageWidth;
    this._pageHeight = options.pageHeight;
    this._scale = options.scale ?? 1;
    this._tool = options.initialTool ?? "select";
    this._style = options.initialStyle ?? { ...DEFAULT_SHAPE_STYLE };
    this._mergeHighlights = options.mergeHighlights ?? true;
    this._selectionOptions = options.selectionOptions;
    this._readOnly = options.readOnly ?? false;
    this._enablePing = options.enablePing ?? true;
    this._defaultActivationAnimation =
      options.defaultActivationAnimation ?? "ping";

    this._shared = options.document !== undefined && options.pageId !== undefined;
    this._doc = this._shared ? (options.document ?? null) : null;
    this._pageId = this._shared
      ? toPageId(options.pageId as string | number)
      : STANDALONE_PAGE;

    if (options.initialShapes) {
      if (this._doc) this._doc.setPageShapes(this._pageId, options.initialShapes);
      else this._pageShapes = [...options.initialShapes];
    }
  }

  // ═══════════════════════════════════════════════════════════════
  // LIFECYCLE
  // ═══════════════════════════════════════════════════════════════

  /**
   * Attach to a canvas element: creates the page view (shared document) or the
   * standalone engine on it.
   */
  attach(canvas: HTMLCanvasElement, textLayer?: HTMLElement): void {
    if (this._doodl || this._view) {
      this.detach();
    }

    this._canvas = canvas;
    this._textLayer = textLayer ?? null;

    // The engine reads the canvas size as logical (CSS) pixels and applies the
    // device pixel ratio itself.
    const logicalWidth = Math.round(this._pageWidth * this._scale);
    const logicalHeight = Math.round(this._pageHeight * this._scale);
    canvas.width = logicalWidth;
    canvas.height = logicalHeight;

    if (this._shared && this._doc) {
      // The host defined the page: its size wins over the canvas size.
      this._doc.definePage(this._pageId, {
        width: this._pageWidth,
        height: this._pageHeight,
      });
      this._view = createPageView(this._doc, this._pageId, canvas, {
        scale: this._scale,
        textLayer: this._textLayer,
        backgroundColor: "transparent",
        mergeHighlights: this._mergeHighlights,
        selectionOptions: this._selectionOptions,
        enablePing: this._enablePing,
        defaultActivationAnimation: this._defaultActivationAnimation,
        syncPageSize: false,
      });
    } else {
      this._doodl = createDoodl(canvas, {
        backgroundColor: "transparent",
        textLayer: textLayer,
        initialTool: this._tool,
        initialStyle: this._style,
        scale: this._scale, // CRITICAL: Pass scale for correct coordinate handling
        mergeHighlights: this._mergeHighlights,
        selectionOptions: this._selectionOptions,
        readOnly: this._readOnly,
        enablePing: this._enablePing,
        defaultActivationAnimation: this._defaultActivationAnimation,
      });
      this._doc = this._doodl.getDocument();
      // Load existing shapes (page coordinates = engine coordinates)
      this._syncShapesToCanvas();
    }

    this._connect();
  }

  /**
   * Detach from the canvas. A shared document keeps every mark, the selection and
   * the history; a standalone engine is destroyed together with its document.
   */
  detach(): void {
    this._disconnect();
    if (this._doodl) {
      this._pageShapes = this._shapesOfDocument();
      this._doodl.destroy();
      this._doodl = null;
      this._doc = null;
    }
    this._view?.destroy();
    this._view = null;
    this._canvas = null;
    this._textLayer = null;
  }

  /**
   * Cleanup resources
   */
  destroy(): void {
    this.detach();
    this._listeners.clear();
  }

  /** The document this controller works on once attached (a shared one: always). */
  getDocument(): AnnotationDocument | null {
    return this._doc;
  }

  /** The page id this controller works on (`"main"` for a standalone controller). */
  getPageId(): PageId {
    return this._pageId;
  }

  private _connect(): void {
    this._disconnect();
    const doc = this._doc;
    if (!doc) return;
    this._lastSelection = doc.getSelection().byPage.get(this._pageId) ?? [];
    this._offDocument = [
      doc.on("shapesChange", (pageId, shapes, meta) => {
        if (pageId !== this._pageId || this._isTransforming) return;
        // The host's own syncs through a shared document are not echoed.
        if (this._shared && meta.origin === "host") return;
        const out = [...untagShapes(shapes)];
        if (!this._shared) this._pageShapes = out;
        this._emit("shapesChange", out, meta);
      }),
      doc.on("selectionChange", (event) => {
        const ids = event.byPage.get(this._pageId) ?? [];
        if (
          ids.length === this._lastSelection.length &&
          ids.every((id, i) => id === this._lastSelection[i])
        ) {
          return;
        }
        this._lastSelection = ids;
        this._emit("selectionChange", [...ids]);
      }),
      doc.on("historyChange", (state) =>
        this._emit("historyChange", {
          canUndo: state.canUndo,
          canRedo: state.canRedo,
        })
      ),
      doc.on("toolChange", (tool) => this._emit("toolChange", tool)),
      doc.on("styleChange", (style) => this._emit("styleChange", { ...style })),
      doc.on("shapeClick", (event) => {
        if (event.pageId !== this._pageId) return;
        this._emit("shapeClick", event);
      }),
    ];
  }

  private _disconnect(): void {
    for (const off of this._offDocument) off();
    this._offDocument = [];
  }

  /** The engine drawing this page (the standalone `Doodl` or the page view). */
  private get _engine(): Doodl | PageView | null {
    return this._doodl ?? this._view;
  }

  // ═══════════════════════════════════════════════════════════════
  // SCALE
  // ═══════════════════════════════════════════════════════════════

  /**
   * Get current scale
   */
  getScale(): number {
    return this._scale;
  }

  /**
   * Get the canvas element this controller is attached to
   */
  getCanvas(): HTMLCanvasElement | null {
    return this._canvas;
  }

  /**
   * Set scale factor. The canvas is resized and redrawn in place: the engine, its
   * document, the selection and the history stay.
   */
  setScale(scale: number): void {
    if (scale === this._scale) return;
    this._scale = scale;
    this._resizeCanvas();
    this._engine?.setScale(scale);
  }

  /**
   * Set the page size in native units (the host re-measured the page). The canvas
   * is resized in place; marks keep their page coordinates.
   */
  setPageSize(pageWidth: number, pageHeight: number): void {
    if (pageWidth === this._pageWidth && pageHeight === this._pageHeight) return;
    this._pageWidth = pageWidth;
    this._pageHeight = pageHeight;
    if (this._shared) {
      this._doc?.definePage(this._pageId, { width: pageWidth, height: pageHeight });
    }
    this._resizeCanvas();
  }

  /** Resize the canvas to the page at the current scale (DPR-aware, no rebuild). */
  private _resizeCanvas(): void {
    const logicalWidth = Math.round(this._pageWidth * this._scale);
    const logicalHeight = Math.round(this._pageHeight * this._scale);
    this._engine?.setDimensions(logicalWidth, logicalHeight);
  }

  // ═══════════════════════════════════════════════════════════════
  // SHAPES (always page coordinates externally)
  // ═══════════════════════════════════════════════════════════════

  /**
   * Get all shapes in page coordinates
   */
  getShapes(): DrawShape[] {
    return this._doc ? this._shapesOfDocument() : [...this._pageShapes];
  }

  private _shapesOfDocument(): DrawShape[] {
    return this._doc ? [...untagShapes(this._doc.getPageShapes(this._pageId))] : [];
  }

  /**
   * Set shapes (expects page coordinates). A host sync: no history entry. In a
   * shared document the selection keeps the marks that still exist. Pass
   * `origin: "host"` for a sync that must not be echoed to listeners (the default
   * `"controller"` is reported like any other change).
   */
  setShapes(shapes: DrawShape[], options: { origin?: string } = {}): void {
    if (this._shared && this._doc) {
      this._doc.setPageShapes(this._pageId, shapes, {
        origin: options.origin ?? "controller",
      });
      return;
    }
    this._pageShapes = [...shapes];
    this._syncShapesToCanvas();
    this._emit("shapesChange", this._pageShapes);
  }

  /**
   * Add a shape (expects page coordinates)
   */
  addShape(shape: DrawShape): void {
    this.setShapes([...this.getShapes(), shape]);
  }

  /**
   * Clear all shapes
   */
  clearShapes(): void {
    this.setShapes([]);
  }

  // ═══════════════════════════════════════════════════════════════
  // TOOL & STYLE
  // ═══════════════════════════════════════════════════════════════

  /**
   * Get current tool
   */
  getTool(): DrawTool {
    return this._doc?.tool ?? this._tool;
  }

  /**
   * Set current tool (a shared document: the tool of every page)
   */
  setTool(tool: DrawTool): void {
    this._tool = tool;
    // readOnly locks the tool to select (selection-only)
    this._doc?.setTool(this._doc.readOnly ? "select" : tool);
  }

  /**
   * Get current style
   */
  getStyle(): ShapeStyle {
    return this._doc ? { ...this._doc.style } : this._style;
  }

  /**
   * Set current style (a shared document: the style of every page)
   */
  setStyle(style: Partial<ShapeStyle>): void {
    this._style = { ...this._style, ...style };
    if (this._doc) this._doc.setStyle({ ...this._doc.style, ...style });
  }

  // ═══════════════════════════════════════════════════════════════
  // TEXT LAYER
  // ═══════════════════════════════════════════════════════════════

  /**
   * Set text layer for text-highlight tool
   */
  setTextLayer(textLayer: HTMLElement): void {
    this._textLayer = textLayer;
    this._engine?.setTextLayer(textLayer);
  }

  /**
   * Clear text layer
   */
  clearTextLayer(): void {
    this._textLayer = null;
    if (this._doodl) this._doodl.clearTextLayer();
    else this._view?.setTextLayer(null);
  }

  // ═══════════════════════════════════════════════════════════════
  // UNDO/REDO (through the document history)
  // ═══════════════════════════════════════════════════════════════

  /**
   * Undo the document's last action (any page, in a shared document)
   */
  undo(): boolean {
    return this._doc?.undo() ?? false;
  }

  /**
   * Redo the last undone action
   */
  redo(): boolean {
    return this._doc?.redo() ?? false;
  }

  /**
   * Check if undo is available
   */
  canUndo(): boolean {
    return this._doc?.canUndo() ?? false;
  }

  /**
   * Check if redo is available
   */
  canRedo(): boolean {
    return this._doc?.canRedo() ?? false;
  }

  // ═══════════════════════════════════════════════════════════════
  // SELECTION
  // ═══════════════════════════════════════════════════════════════

  /**
   * Get the selected shape IDs of this page (its share of the document selection)
   */
  getSelectedIds(): string[] {
    return [...(this._doc?.getSelection().byPage.get(this._pageId) ?? [])];
  }

  /**
   * Select shapes by ID. In a shared document this replaces the whole document
   * selection; ids that are not selectable marks of the document are dropped.
   */
  select(ids: string[]): void {
    this._doc?.select(ids, { origin: "host" });
  }

  /**
   * Delete the selected shapes (a shared document: the whole selection, as the
   * Delete key does)
   */
  deleteSelected(): void {
    this._doc?.deleteSelected();
  }

  /**
   * Remove a shape by ID
   */
  removeShape(id: string): void {
    this._doc?.transact("Remove", (tx) => tx.remove(id, this._pageId), {
      origin: "controller",
      bypassReadOnly: true,
    });
  }

  // ═══════════════════════════════════════════════════════════════
  // RENDER
  // ═══════════════════════════════════════════════════════════════

  /**
   * Force re-render
   */
  render(): void {
    this._engine?.render();
  }

  // ═══════════════════════════════════════════════════════════════
  // VISUAL EFFECTS
  // ═══════════════════════════════════════════════════════════════

  /**
   * Show a brief ping animation over a shape, or over several shapes of this
   * page in one call (pass an array; `timing`, `stagger` and `order` of
   * `PingOptions` say how they play). Activation-frame animation for
   * locate/select flash. No-op when `enablePing` is false.
   */
  ping(target: string | readonly string[], options?: PingOptions): void {
    this._engine?.ping(target, options);
  }

  /** Selection-only mode (draw/edit/drag/resize disabled; select still works) */
  setReadOnly(readOnly: boolean): void {
    this._readOnly = readOnly;
    const doc = this._doc;
    if (!doc) return;
    doc.setReadOnly(readOnly);
    if (readOnly && doc.tool !== "select") doc.setTool("select");
  }

  isReadOnly(): boolean {
    return this._doc?.readOnly ?? this._readOnly;
  }

  /** Enable/disable activation-frame `ping()` animation */
  setEnablePing(enablePing: boolean): void {
    this._enablePing = enablePing;
    this._engine?.setEnablePing(enablePing);
  }

  isPingEnabled(): boolean {
    return this._engine?.isPingEnabled() ?? this._enablePing;
  }

  setDefaultActivationAnimation(type: ActivationAnimationType): void {
    this._defaultActivationAnimation = type;
    this._engine?.setDefaultActivationAnimation(type);
  }

  getDefaultActivationAnimation(): ActivationAnimationType {
    return (
      this._engine?.getDefaultActivationAnimation() ??
      this._defaultActivationAnimation
    );
  }

  // ═══════════════════════════════════════════════════════════════
  // INTERNAL
  // ═══════════════════════════════════════════════════════════════

  /**
   * Sync page shapes to the standalone engine
   *
   * Note: the engine works in page units (the render driver scales by `scale`),
   * so its coordinates are page coordinates. No transformation needed.
   */
  private _syncShapesToCanvas(): void {
    if (!this._doodl) return;

    this._isTransforming = true;
    try {
      this._doodl.setShapes([...this._pageShapes]);
    } finally {
      this._isTransforming = false;
    }
  }

  // ═══════════════════════════════════════════════════════════════
  // EVENTS
  // ═══════════════════════════════════════════════════════════════

  /**
   * Subscribe to an event
   */
  on<T extends PageAnnotationEventName>(
    event: T,
    callback: PageAnnotationEvents[T]
  ): void {
    if (!this._listeners.has(event)) {
      this._listeners.set(event, new Set());
    }
    this._listeners
      .get(event)!
      .add(callback as EventCallback<PageAnnotationEventName>);
  }

  /**
   * Unsubscribe from an event
   */
  off<T extends PageAnnotationEventName>(
    event: T,
    callback: PageAnnotationEvents[T]
  ): void {
    this._listeners
      .get(event)
      ?.delete(callback as EventCallback<PageAnnotationEventName>);
  }

  private _emit<T extends PageAnnotationEventName>(
    event: T,
    ...args: Parameters<PageAnnotationEvents[T]>
  ): void {
    const callbacks = this._listeners.get(event);
    if (callbacks) {
      for (const cb of [...callbacks]) {
        (cb as (...a: Parameters<PageAnnotationEvents[T]>) => void)(...args);
      }
    }
  }
}

/**
 * Create a new PageAnnotationController
 */
export function createPageAnnotationController(
  options: PageAnnotationControllerOptions
): PageAnnotationController {
  return new PageAnnotationController(options);
}
