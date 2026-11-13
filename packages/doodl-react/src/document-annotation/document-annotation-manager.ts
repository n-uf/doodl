/**
 * Document Annotation Manager
 *
 * Central manager for multi-page document annotations.
 * Supports both focus mode (single page) and exploded mode (all pages).
 *
 * @deprecated An adapter over `AnnotationDocument` (`manager.document`), kept
 * working for one release cycle. Create the document with `useAnnotationDocument`
 * (or `createAnnotationDocument`), join pages with `AnnotationDocumentProvider` and
 * `PageAnnotationLayer`, and read selection and history with `useDocumentSelection`
 * and `useDocumentHistory`. Differences from the old standalone manager:
 * - History is the document's: patch-based (undo reverts only the entry's own
 *   changes). The view mode no longer changes history; the history mode is chosen
 *   once, at construction, from `historyConfig` for the initial view mode
 *   (`"per-page"` becomes the document's per-page history, `"global"` its one
 *   ordered stack). `transitionBehavior` is ignored.
 * - Setting a page's shapes to what it already holds changes and records nothing.
 * - `PageAnnotationState.history` is always empty.
 */

import {
  DEFAULT_SHAPE_STYLE,
  createAnnotationDocument,
  type AnnotationDocument,
  type DrawShape,
  type DrawTool,
  type PageId,
  type ShapeStyle,
} from "@n-uf/doodl";
import { untagShapes } from "./shape-utils";
import type {
  DocumentAnnotationData,
  DocumentAnnotationEventName,
  DocumentAnnotationEvents,
  DocumentAnnotationManagerOptions,
  HistoryConfig,
  HistoryMode,
  HistoryState,
  PageAnnotationState,
  UndoRedoResult,
  ViewMode,
} from "./types";

const DEFAULT_MAX_HISTORY = 50;

/** Page size the adapter registers (US Letter in points) until a layer defines the real one. */
const PLACEHOLDER_PAGE = { width: 612, height: 792 };

/** Origins of changes that are not edits (they do not make a page dirty). */
const CLEAN_ORIGINS = new Set(["init", "import"]);

type EventCallback<T extends DocumentAnnotationEventName> =
  DocumentAnnotationEvents[T];

/**
 * @deprecated Use `AnnotationDocument` (see the class comment).
 */
export class DocumentAnnotationManager {
  // The document that holds marks, selection, tool, style, active page and history
  private _doc: AnnotationDocument;
  private _totalPages: number;
  private _dirty = new Set<number>();
  private _offDocument: (() => void)[] = [];

  // View state
  private _viewMode: ViewMode;

  // History
  private _historyConfig: HistoryConfig;
  private _historyMode: HistoryMode;

  // Events
  private _listeners = new Map<
    DocumentAnnotationEventName,
    Set<EventCallback<DocumentAnnotationEventName>>
  >();

  constructor(options: DocumentAnnotationManagerOptions) {
    this._totalPages = options.totalPages;
    this._viewMode = options.initialViewMode ?? "focus";

    // History config
    this._historyConfig = options.historyConfig ?? {
      explodedMode: "global",
      focusMode: "per-page",
      transitionBehavior: "clear",
    };
    this._historyMode = this._getHistoryModeFor(this._viewMode);

    const pages: { id: PageId; width: number; height: number }[] = [];
    for (let i = 1; i <= this._totalPages; i++) {
      pages.push({ id: String(i), ...PLACEHOLDER_PAGE });
    }
    this._doc = createAnnotationDocument({
      pages,
      initialShapes: options.initialShapes
        ? [...options.initialShapes].map(
            ([page, shapes]) => [String(page), shapes.map((s) => ({ ...s }))] as const
          )
        : undefined,
      tool: options.initialTool ?? "select",
      style: options.initialStyle ?? { ...DEFAULT_SHAPE_STYLE },
      history: {
        mode: this._historyMode === "per-page" ? "per-page" : "document",
        maxEntries: options.maxHistorySize ?? DEFAULT_MAX_HISTORY,
      },
    });

    const doc = this._doc;
    this._offDocument = [
      doc.on("shapesChange", (pageId, shapes, meta) => {
        const pageNumber = Number(pageId);
        if (!CLEAN_ORIGINS.has(meta.origin)) this._dirty.add(pageNumber);
        this._emit("shapesChange", pageNumber, [...untagShapes(shapes)]);
      }),
      doc.on("historyChange", () => this._emitHistoryChange()),
      doc.on("activePageChange", (pageId) => {
        if (pageId !== null) this._emit("activePageChange", Number(pageId));
      }),
      doc.on("toolChange", (tool) => this._emit("toolChange", tool)),
      doc.on("styleChange", (style) => this._emit("styleChange", { ...style })),
    ];
  }

  /**
   * The document behind this manager: pass it to `AnnotationDocumentProvider`
   * (or `PageAnnotationLayer`'s `document` prop) to show its pages.
   */
  get document(): AnnotationDocument {
    return this._doc;
  }

  // ===========================================================================
  // GETTERS
  // ===========================================================================

  get totalPages(): number {
    return this._totalPages;
  }

  get viewMode(): ViewMode {
    return this._viewMode;
  }

  get activePageNumber(): number {
    const active = this._doc.activePageId;
    return active === null ? 1 : Number(active);
  }

  get tool(): DrawTool {
    return this._doc.tool;
  }

  get style(): ShapeStyle {
    return { ...this._doc.style };
  }

  get historyConfig(): HistoryConfig {
    return { ...this._historyConfig };
  }

  // ===========================================================================
  // PAGE OPERATIONS
  // ===========================================================================

  private _hasPage(pageNumber: number): boolean {
    return Number.isInteger(pageNumber) && pageNumber >= 1 && pageNumber <= this._totalPages;
  }

  /**
   * Get shapes for a page
   */
  getPageShapes(pageNumber: number): DrawShape[] {
    if (!this._hasPage(pageNumber)) return [];
    return [...untagShapes(this._doc.getPageShapes(String(pageNumber)))];
  }

  /**
   * Set shapes for a page (with history tracking)
   */
  setPageShapes(pageNumber: number, shapes: DrawShape[]): void {
    if (!this._hasPage(pageNumber)) return;
    this._doc.setPageShapes(
      String(pageNumber),
      shapes.map((s) => ({ ...s })),
      { history: true, origin: "manager" }
    );
  }

  /**
   * Add a shape to a page
   */
  addShape(pageNumber: number, shape: DrawShape): void {
    const currentShapes = this.getPageShapes(pageNumber);
    this.setPageShapes(pageNumber, [...currentShapes, shape]);
  }

  /**
   * Remove a shape from a page
   */
  removeShape(pageNumber: number, shapeId: string): void {
    const currentShapes = this.getPageShapes(pageNumber);
    this.setPageShapes(
      pageNumber,
      currentShapes.filter((s) => s.id !== shapeId)
    );
  }

  /**
   * Update a shape on a page
   */
  updateShape(
    pageNumber: number,
    shapeId: string,
    updates: Partial<DrawShape>
  ): void {
    const currentShapes = this.getPageShapes(pageNumber);
    this.setPageShapes(
      pageNumber,
      currentShapes.map((s) =>
        s.id === shapeId ? ({ ...s, ...updates } as DrawShape) : s
      )
    );
  }

  /**
   * Clear all shapes from a page
   */
  clearPage(pageNumber: number): void {
    this.setPageShapes(pageNumber, []);
  }

  /**
   * Get all pages state (for rendering)
   */
  getAllPages(): PageAnnotationState[] {
    const pages: PageAnnotationState[] = [];
    for (let i = 1; i <= this._totalPages; i++) {
      pages.push({
        pageNumber: i,
        shapes: this.getPageShapes(i),
        history: { undoStack: [], redoStack: [] },
        isDirty: this._dirty.has(i),
      });
    }
    return pages;
  }

  /**
   * Get all shapes as flat array
   */
  getAllShapesFlat(): DrawShape[] {
    const all: DrawShape[] = [];
    for (let i = 1; i <= this._totalPages; i++) {
      all.push(...this.getPageShapes(i));
    }
    return all;
  }

  // ===========================================================================
  // HISTORY OPERATIONS
  // ===========================================================================

  /**
   * Undo last action
   * @param pageNumber - Page to undo on (for per-page mode)
   */
  undo(pageNumber?: number): UndoRedoResult {
    return this._apply("undo", pageNumber);
  }

  /**
   * Revert or reapply the latest entry and report the page it changed first.
   * Per-page history: the latest entry touching `pageNumber` (default: the active page).
   */
  private _apply(kind: "undo" | "redo", pageNumber?: number): UndoRedoResult {
    const state = this._doc.historyState();
    const pages = kind === "undo" ? state.undoPageIds : state.redoPageIds;
    const target = pageNumber ?? this.activePageNumber;
    const ok =
      kind === "undo"
        ? this._doc.undo(String(target))
        : this._doc.redo(String(target));
    if (!ok) return { success: false, affectedPage: null, shapes: null };
    const affected =
      this._historyMode === "per-page" ? target : Number(pages[0] ?? target);
    return {
      success: true,
      affectedPage: affected,
      shapes: this.getPageShapes(affected),
    };
  }

  /**
   * Redo last undone action
   * @param pageNumber - Page to redo on (for per-page mode)
   */
  redo(pageNumber?: number): UndoRedoResult {
    return this._apply("redo", pageNumber);
  }

  /**
   * Check if undo is available
   */
  canUndo(pageNumber?: number): boolean {
    return this._doc.canUndo(pageNumber === undefined ? undefined : String(pageNumber));
  }

  /**
   * Check if redo is available
   */
  canRedo(pageNumber?: number): boolean {
    return this._doc.canRedo(pageNumber === undefined ? undefined : String(pageNumber));
  }

  /**
   * Get current history state
   */
  getHistoryState(pageNumber?: number): HistoryState {
    return {
      canUndo: this.canUndo(pageNumber),
      canRedo: this.canRedo(pageNumber),
    };
  }

  /**
   * Peek at which page would be affected by undo (global mode only)
   */
  peekUndoPage(): number | null {
    if (this._historyMode === "global") {
      const first = this._doc.historyState().undoPageIds[0];
      return first === undefined ? null : Number(first);
    }
    return this.activePageNumber;
  }

  /**
   * Peek at which page would be affected by redo (global mode only)
   */
  peekRedoPage(): number | null {
    if (this._historyMode === "global") {
      const first = this._doc.historyState().redoPageIds[0];
      return first === undefined ? null : Number(first);
    }
    return this.activePageNumber;
  }

  // ===========================================================================
  // MODE OPERATIONS
  // ===========================================================================

  /**
   * Set view mode (focus or exploded)
   */
  setViewMode(mode: ViewMode): void {
    if (mode === this._viewMode) return;

    // The view mode no longer changes the history (the document keeps one).
    this._viewMode = mode;
    this._emit("viewModeChange", mode);
  }

  /**
   * Set active page (focus mode)
   */
  setActivePage(pageNumber: number): void {
    if (!this._hasPage(pageNumber)) return;
    this._doc.setActivePage(String(pageNumber));
  }

  // ===========================================================================
  // TOOL & STYLE
  // ===========================================================================

  /**
   * Set current tool
   */
  setTool(tool: DrawTool): void {
    this._doc.setTool(tool);
  }

  /**
   * Set current style
   */
  setStyle(style: Partial<ShapeStyle>): void {
    this._doc.setStyle({ ...this._doc.style, ...style });
  }

  // ===========================================================================
  // SERIALIZATION
  // ===========================================================================

  /**
   * Export all annotations
   */
  exportAll(): DocumentAnnotationData {
    const pages: Record<number, DrawShape[]> = {};
    for (let pageNumber = 1; pageNumber <= this._totalPages; pageNumber++) {
      const shapes = this.getPageShapes(pageNumber);
      if (shapes.length > 0) {
        pages[pageNumber] = shapes;
      }
    }

    return {
      version: 1,
      totalPages: this._totalPages,
      pages,
      metadata: {
        createdAt: new Date().toISOString(),
        modifiedAt: new Date().toISOString(),
      },
    };
  }

  /**
   * Import annotations (replaces current state)
   */
  importAll(data: DocumentAnnotationData): void {
    // Clear history
    this._doc.clearHistory();

    // Update pages (every page reports, changed or not, as before)
    for (let i = 1; i <= this._totalPages; i++) {
      const shapes = data.pages[i] ?? [];
      const changed = this._doc.setPageShapes(String(i), shapes, { origin: "import" });
      this._dirty.delete(i);
      if (!changed) this._emit("shapesChange", i, [...shapes]);
    }

    this._emitHistoryChange();
  }

  /**
   * Export as JSON string
   */
  exportJSON(): string {
    return JSON.stringify(this.exportAll(), null, 2);
  }

  /**
   * Import from JSON string
   */
  importJSON(json: string): void {
    const data = JSON.parse(json) as DocumentAnnotationData;
    this.importAll(data);
  }

  // ===========================================================================
  // EVENTS
  // ===========================================================================

  /**
   * Subscribe to event
   */
  on<T extends DocumentAnnotationEventName>(
    event: T,
    callback: DocumentAnnotationEvents[T]
  ): void {
    if (!this._listeners.has(event)) {
      this._listeners.set(event, new Set());
    }
    this._listeners
      .get(event)!
      .add(callback as EventCallback<DocumentAnnotationEventName>);
  }

  /**
   * Unsubscribe from event
   */
  off<T extends DocumentAnnotationEventName>(
    event: T,
    callback: DocumentAnnotationEvents[T]
  ): void {
    this._listeners
      .get(event)
      ?.delete(callback as EventCallback<DocumentAnnotationEventName>);
  }

  // ===========================================================================
  // INTERNAL
  // ===========================================================================

  private _getHistoryModeFor(viewMode: ViewMode): HistoryMode {
    return viewMode === "exploded"
      ? this._historyConfig.explodedMode
      : this._historyConfig.focusMode;
  }

  private _emit<T extends DocumentAnnotationEventName>(
    event: T,
    ...args: Parameters<DocumentAnnotationEvents[T]>
  ): void {
    const callbacks = this._listeners.get(event);
    if (callbacks) {
      for (const cb of callbacks) {
        (cb as (...a: Parameters<DocumentAnnotationEvents[T]>) => void)(...args);
      }
    }
  }

  private _emitHistoryChange(): void {
    this._emit("historyChange", this.getHistoryState());
  }
}

/**
 * Create a new DocumentAnnotationManager
 */
export function createDocumentAnnotationManager(
  options: DocumentAnnotationManagerOptions
): DocumentAnnotationManager {
  return new DocumentAnnotationManager(options);
}

