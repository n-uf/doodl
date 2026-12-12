/**
 * AnnotationDocument: the one owner of everything a person thinks of as "the
 * document" (core, no DOM).
 *
 * It holds every mark tagged with its page, the one selection, tool, style and
 * readOnly flag, the active page, the single gesture lock, one undo history,
 * the pending locate/ping queue and the events. Page views are thin: they draw
 * a page's marks, hit-test, and forward input here.
 */

import { getShapeBounds } from "../shapes/common/dispatch";
import type { DrawShape } from "../shapes/common/types/shape";
import { createPolygonShape } from "../shapes/polygon/types";
import { DEFAULT_MARKER_SETTINGS, type MarkerSettings } from "../shapes/text-highlight/render";
import { DEFAULT_TEXT_TOOL_STYLE, mergeTextStyle, type TextStyle } from "../shapes/text/types";
import type { CanvasDrawTool, DrawTool } from "../tools";
import { makeEnvelope, readState, readStateJSON } from "../drivers/state-format";
import { isDeletable, isPersisted, isSelectable, isTracked } from "../types/behavior";
import type { Bounds, Point } from "../types/geometry";
import type { DrawingState, ShapeUpdate } from "../types/state";
import { DEFAULT_SHAPE_STYLE, type ShapeStyle } from "../types/style";
import { runDocumentCommand } from "./document-commands";
import {
  DocumentHistory,
  deepEqual,
  patchPageIds,
} from "./document-history";
import {
  applyClick,
  makeSelection,
  SelectionModel,
  sameSelection,
} from "./document-selection";
import { reportListenerError } from "../report-error";
import { GestureLock } from "./gesture-lock";
import {
  type AnnotationDocumentOptions,
  type ClickOptions,
  type ClickTarget,
  type DocShape,
  type DocumentCommand,
  type DocumentEventName,
  type DocumentEvents,
  type DocumentGesture,
  type DocumentPageView,
  type DocumentPingOptions,
  type DocumentSelection,
  type GestureCommitOptions,
  type GestureEndReason,
  type GestureInfo,
  type GestureOptions,
  type MarkerSettingsInput,
  type OwnMarkerSettings,
  type DocumentHistoryState,
  type PageId,
  type PageIdInput,
  type PageInfo,
  type PageSize,
  type SelectMode,
  type SetPageShapesOptions,
  type ShapePatch,
  type ShapesChangeMeta,
  type TransactOptions,
  type DocumentTransaction,
  type TransactionBuilder,
  type TransactionPatch,
  toPageId,
} from "./types";

const EMPTY_SHAPES: readonly DocShape[] = Object.freeze([]);
const MAX_PENDING_PINGS_PER_PAGE = 20;

/** One mark goes to a view as a string (as before), several as an array. */
function pingTarget(ids: string[]): string | string[] {
  return ids.length === 1 ? ids[0]! : ids;
}

/**
 * Report an error a listener (or a view's `invalidate`) threw. It is thrown again
 * outside the call that caused it, so it still reaches the console and the page's
 * error handlers (`reportError` where there is one, else a microtask that throws),
 * and the document goes on with the other listeners and the later events.
 */
export { reportListenerError };

const DEFAULT_GESTURE_LABELS: Record<string, string> = {
  draw: "Draw",
  polygon: "Draw",
  move: "Move",
  resize: "Resize",
  vertex: "Edit",
};

function tag(shape: DrawShape, pageId: PageId): DocShape {
  return shape.pageId === pageId ? (shape as DocShape) : { ...shape, pageId };
}

/**
 * `base` with only the fields that differ between `before` and `after` laid over it: a
 * changed or added field takes its `after` value, a removed one is removed. So a change
 * made to a mark as it was lands on the mark as it is now, and what else changed in
 * between (a drag's move) stays.
 */
function overlayChanges(base: DocShape, before: DocShape, after: DocShape): DocShape {
  const next = { ...base } as Record<string, unknown>;
  const b = before as unknown as Record<string, unknown>;
  const a = after as unknown as Record<string, unknown>;
  for (const key of new Set([...Object.keys(b), ...Object.keys(a)])) {
    if (deepEqual(b[key], a[key])) continue;
    if (key in a) next[key] = a[key];
    else delete next[key];
  }
  return next as unknown as DocShape;
}

/** `selectionAdjustingTools` when not given: the shape tools. Pen and Highlight write over the selection. */
const SELECTION_ADJUSTING_TOOLS: readonly CanvasDrawTool[] = Object.freeze([
  "rect",
  "ellipse",
  "polygon",
  "text",
]);
const CANVAS_DRAW_TOOLS: readonly CanvasDrawTool[] = [
  ...SELECTION_ADJUSTING_TOOLS,
  "freehand",
  "highlight",
];

const MARKER_KEYS = Object.keys(DEFAULT_MARKER_SETTINGS) as (keyof MarkerSettings)[];

/**
 * A document's own marker fields with an input applied: a finite number sets a field,
 * `null` clears it (it follows the default again), anything else is ignored. Gives
 * `null` when no own field is left.
 */
function mergeOwnMarkerSettings(
  base: OwnMarkerSettings | null,
  input: MarkerSettingsInput
): OwnMarkerSettings | null {
  // plain JS may pass undefined: nothing to apply, the fields stay as they are
  if (input == null) return base;
  const next: Partial<MarkerSettings> = { ...base };
  for (const key of MARKER_KEYS) {
    const value = input[key];
    if (value === null) delete next[key];
    else if (typeof value === "number" && Number.isFinite(value)) next[key] = value;
  }
  return Object.keys(next).length > 0 ? next : null;
}

/**
 * A change is a step when the mark before it or the mark after it is tracked (as in
 * `Doodl`), so making a tracked mark untracked, or the other way, is undoable.
 */
const isTrackedPatch = (p: ShapePatch): boolean =>
  (p.before !== null && isTracked(p.before.behavior)) ||
  (p.after !== null && isTracked(p.after.behavior));

// =============================================================================
// STAGING (copy-on-write edits, turned into patches)
// =============================================================================

interface StagedFirst {
  pageId: PageId;
  id: string;
  before: DocShape | null;
  index: number;
}

/** Edits applied to copies of page lists; `finish()` yields the patches and changed pages. */
class Staging {
  private working = new Map<PageId, DocShape[]>();
  private first = new Map<string, StagedFirst>();

  constructor(
    private readonly read: (pageId: PageId) => readonly DocShape[],
    private readonly pageOfId: (id: string) => PageId | undefined,
    private readonly warn: (key: string, message: string) => void
  ) {}

  private view(pageId: PageId): readonly DocShape[] {
    return this.working.get(pageId) ?? this.read(pageId);
  }

  private arr(pageId: PageId): DocShape[] {
    let a = this.working.get(pageId);
    if (!a) {
      a = [...this.read(pageId)];
      this.working.set(pageId, a);
    }
    return a;
  }

  private note(pageId: PageId, id: string, before: DocShape | null, index: number): void {
    const key = `${pageId}\u0000${id}`;
    if (!this.first.has(key)) this.first.set(key, { pageId, id, before, index });
  }

  find(id: string, hint?: PageId): { pageId: PageId; index: number } | null {
    if (hint !== undefined) {
      const i = this.view(hint).findIndex((s) => s.id === id);
      return i >= 0 ? { pageId: hint, index: i } : null;
    }
    for (const pid of this.working.keys()) {
      const i = this.view(pid).findIndex((s) => s.id === id);
      if (i >= 0) return { pageId: pid, index: i };
    }
    const pid = this.pageOfId(id);
    if (pid !== undefined && !this.working.has(pid)) {
      const i = this.view(pid).findIndex((s) => s.id === id);
      if (i >= 0) return { pageId: pid, index: i };
    }
    return null;
  }

  get(id: string, pageId?: PageId): DocShape | undefined {
    const f = this.find(id, pageId);
    return f ? this.view(f.pageId)[f.index] : undefined;
  }

  /**
   * Add a mark. An id already on that page updates it. With `unique` (the user path:
   * transactions and gestures), a selectable id that already lives on another page
   * warns and updates that mark in place on its own page; backdrop duplicates stay
   * per page. Host syncs pass `unique: false` (the host owns its data).
   */
  add(pageId: PageId, shape: DrawShape, unique = true): void {
    const existing = this.find(shape.id, pageId);
    if (existing) {
      this.update(shape, pageId);
      return;
    }
    if (unique && isSelectable(shape.behavior)) {
      const other = this.find(shape.id);
      const otherShape = other ? this.view(other.pageId)[other.index] : undefined;
      if (other && otherShape && isSelectable(otherShape.behavior)) {
        this.warn(
          `add:${shape.id}`,
          `add(): selectable id "${shape.id}" already exists on page ${other.pageId}; updating that mark instead of adding a duplicate on page ${pageId}`
        );
        this.update(shape, other.pageId);
        return;
      }
    }
    const a = this.arr(pageId);
    this.note(pageId, shape.id, null, a.length);
    a.push(tag(shape, pageId));
  }

  update(shape: DrawShape, pageId?: PageId): boolean {
    const hint = pageId ?? shape.pageId;
    const found =
      (hint !== undefined ? this.find(shape.id, hint) : null) ??
      (pageId === undefined ? this.find(shape.id) : null);
    if (!found) return false;
    const existing = this.view(found.pageId)[found.index] as DocShape;
    const next = tag(shape, found.pageId);
    if (existing === next || deepEqual(existing, next)) return true;
    this.note(found.pageId, shape.id, existing, found.index);
    this.arr(found.pageId)[found.index] = next;
    return true;
  }

  remove(id: string, pageId?: PageId): boolean {
    const found = this.find(id, pageId);
    if (!found) return false;
    const existing = this.view(found.pageId)[found.index] as DocShape;
    this.note(found.pageId, id, existing, found.index);
    this.arr(found.pageId).splice(found.index, 1);
    return true;
  }

  /** Put the page's list in the given id order (ids not listed keep their relative order at the end). */
  setOrder(pageId: PageId, ids: readonly string[]): void {
    const cur = this.view(pageId);
    const byId = new Map(cur.map((s) => [s.id, s] as const));
    const next: DocShape[] = [];
    for (const id of ids) {
      const s = byId.get(id);
      if (s) {
        next.push(s);
        byId.delete(id);
      }
    }
    for (const s of byId.values()) next.push(s);
    if (next.length === cur.length && next.every((s, i) => s === cur[i])) return;
    this.working.set(pageId, next);
  }

  /** Apply one patch in a direction. Missing targets are skipped, never resurrected or clobbered. */
  restore(patch: ShapePatch, direction: "undo" | "redo"): void {
    const to = direction === "undo" ? patch.before : patch.after;
    const from = direction === "undo" ? patch.after : patch.before;
    const found = this.find(patch.id, patch.pageId);
    if (to === null) {
      if (found && from !== null) this.remove(patch.id, patch.pageId);
    } else if (from === null) {
      if (!found) {
        const a = this.arr(patch.pageId);
        const i = Math.min(Math.max(patch.index, 0), a.length);
        this.note(patch.pageId, patch.id, null, i);
        a.splice(i, 0, to);
      }
    } else if (found) {
      const existing = this.view(found.pageId)[found.index] as DocShape;
      if (!deepEqual(existing, to)) {
        this.note(found.pageId, patch.id, existing, found.index);
        this.arr(found.pageId)[found.index] = to;
      }
    }
  }

  finish(): { patches: ShapePatch[]; pages: Map<PageId, DocShape[]> } {
    const patches: ShapePatch[] = [];
    for (const e of this.first.values()) {
      const list = this.working.get(e.pageId) ?? this.read(e.pageId);
      const idx = list.findIndex((s) => s.id === e.id);
      const after = idx >= 0 ? (list[idx] as DocShape) : null;
      if (e.before === null && after === null) continue;
      if (e.before && after && (e.before === after || deepEqual(e.before, after))) continue;
      patches.push({
        pageId: e.pageId,
        id: e.id,
        before: e.before,
        after,
        index: e.before ? e.index : idx,
      });
    }
    const pages = new Map<PageId, DocShape[]>();
    for (const [pid, a] of this.working) {
      const orig = this.read(pid);
      if (a.length !== orig.length || a.some((s, i) => s !== orig[i])) pages.set(pid, a);
    }
    return { patches, pages };
  }
}

/** The builder handed to `transact`. */
class TxBuilder implements TransactionBuilder {
  selection: SelectionModel | null = null;

  constructor(
    readonly staging: Staging,
    private readonly currentSelection: () => string[]
  ) {}

  add(pageId: PageIdInput, shape: DrawShape): void {
    this.staging.add(toPageId(pageId), shape);
  }

  update(shape: DrawShape, pageId?: PageIdInput): boolean {
    return this.staging.update(shape, pageId === undefined ? undefined : toPageId(pageId));
  }

  remove(id: string, pageId?: PageIdInput): boolean {
    return this.staging.remove(id, pageId === undefined ? undefined : toPageId(pageId));
  }

  get(id: string, pageId?: PageIdInput): DocShape | undefined {
    return this.staging.get(id, pageId === undefined ? undefined : toPageId(pageId));
  }

  select(ids: readonly string[], mode: SelectMode = "replace"): void {
    this.selection ??= new SelectionModel(this.currentSelection());
    this.selection.apply(ids, mode);
  }
}

// =============================================================================
// GESTURE SESSION
// =============================================================================

/** A loaded mark with no page to be on yet, and where it stood in the file (`at` marks in). */
interface HeldMark {
  shape: DrawShape;
  /** The page it is held for (the page it names, or `options.pageId` of the load), or null when it has none. */
  page: PageId | null;
  at: number;
}

interface GestureHooks {
  preview(g: GestureSession): void;
  cancel(g: GestureSession): void;
  commit(
    g: GestureSession,
    shapes: readonly DocShape[],
    options: GestureCommitOptions,
    reason: GestureEndReason
  ): DocumentTransaction | null;
  style(): ShapeStyle;
}

class GestureSession implements DocumentGesture {
  readonly id: number;
  readonly pageId: PageId;
  readonly kind: string;
  readonly multiClick: boolean;
  private _active = true;
  private _endReason: GestureEndReason | null = null;
  private _points: Point[] = [];
  private _shapes: DocShape[] = [];

  constructor(
    info: GestureInfo,
    private readonly hooks: GestureHooks,
    /** Ids on the page when the gesture began: a commit never re-adds one the host removed since. */
    readonly knownIds: ReadonlySet<string>,
    /** `GestureOptions.takeBack` (multi-click gestures only). */
    private readonly _takeBack?: () => boolean
  ) {
    this.id = info.id;
    this.pageId = info.pageId;
    this.kind = info.kind;
    this.multiClick = info.multiClick;
  }

  /** Undo can take back a click of this gesture (an open polygon whose owner can). */
  get canTakeBack(): boolean {
    return this.multiClick && this._takeBack !== undefined;
  }

  /** Undo while it is open: its owner takes back the last click. */
  takeBack(): boolean {
    return this.canTakeBack && this._takeBack!() === true;
  }

  get active(): boolean {
    return this._active;
  }

  get points(): readonly Point[] {
    return this._points;
  }

  get shapes(): readonly DocShape[] {
    return this._shapes;
  }

  setPreview(shapes: readonly DrawShape[]): void {
    if (!this._active) return;
    this._shapes = shapes.map((s) => tag(s, this.pageId));
    this.hooks.preview(this);
  }

  addPoint(point: Point): void {
    if (!this._active) return;
    this._points.push({ x: point.x, y: point.y });
  }

  commit(options: GestureCommitOptions = {}): DocumentTransaction | null {
    return this.finish(options, "commit");
  }

  /**
   * @internal commit what the gesture holds so far because a host change touched its
   * marks. The marks in `drop` (the host removes them) are left out of the commit, so
   * there is no step for a mark that is about to be gone.
   */
  _settle(drop?: ReadonlySet<string>): DocumentTransaction | null {
    return this.finish({ select: "keep" }, "settled", drop);
  }

  private finish(
    options: GestureCommitOptions,
    reason: GestureEndReason,
    drop?: ReadonlySet<string>
  ): DocumentTransaction | null {
    if (!this._active) return null;
    let shapes: readonly DocShape[] = drop
      ? this._shapes.filter((s) => !drop.has(s.id))
      : this._shapes;
    if (this.kind === "polygon") {
      // A polygon is always decided from the clicks, never from the preview: the
      // preview may carry a rubber-band cursor vertex. Fewer than 3 clicks drop it;
      // with 3 or more the shape is built from the clicks, keeping the preview's
      // id and style when a preview was set.
      if (this._points.length < 3) {
        this.cancel();
        return null;
      }
      const preview = this._shapes[0];
      const built = createPolygonShape(
        this._points,
        preview ? { ...preview.style } : { ...this.hooks.style() }
      );
      if (preview) built.id = preview.id;
      shapes = [tag(built, this.pageId)];
    }
    this._active = false;
    return this.hooks.commit(this, shapes, options, reason);
  }

  cancel(): void {
    if (!this._active) return;
    this._active = false;
    this.hooks.cancel(this);
  }

  get endReason(): GestureEndReason | null {
    return this._endReason;
  }

  /** @internal marks the session over (document side already released the lock). */
  _deactivate(reason: GestureEndReason): void {
    this._active = false;
    this._endReason = reason;
  }
}

// =============================================================================
// DOCUMENT
// =============================================================================

type Listener = (...args: never[]) => void;

/** Documents made with `history: false` (read by the key binder; not part of the public API). */
const HOST_OWNS_UNDO = new WeakSet<AnnotationDocument>();

/**
 * Whether the document keeps an undo history (false when it was made with
 * `history: false`). The key binder reads it to leave the undo and redo keys to
 * the host. Internal: not exported from the package.
 */
export function documentKeepsHistory(doc: AnnotationDocument): boolean {
  return !HOST_OWNS_UNDO.has(doc);
}

export class AnnotationDocument {
  private readonly pages = new Map<PageId, PageInfo>();
  private readonly store = new Map<PageId, readonly DocShape[]>();
  private readonly versions = new Map<PageId, number>();
  /**
   * Marks of a loaded `doodl.state` that have no page to be on, with the page they are
   * held for: the page they name, or `options.pageId` of the load for a mark that names
   * none (`null` when it has neither: those stay until the next load). Not drawn, not
   * selectable, not in the history; they are placed when `definePage` defines their
   * page and written back as loaded, in place, by `getState`. The one exception: when
   * the file is written with page ids, a mark that was held through `options.pageId`
   * (it named no page itself) is written with that page, so a later load puts it back there.
   */
  private held: HeldMark[] = [];
  private readonly selection = new SelectionModel();
  private readonly lock = new GestureLock();
  private readonly listeners = new Map<DocumentEventName, Set<Listener>>();
  private readonly views = new Map<PageId, Set<DocumentPageView>>();
  private readonly pendingPings = new Map<
    PageId,
    { ids: string[]; options?: DocumentPingOptions }[]
  >();
  private readonly warned = new Set<string>();
  private readonly warnFn: (message: string) => void;
  private readonly now: () => number;

  private readonly history: DocumentHistory;

  private _tool: DrawTool;
  private _style: ShapeStyle;
  private _textStyle: TextStyle;
  private _markerSettings: OwnMarkerSettings | null;
  private _adjustingTools: readonly CanvasDrawTool[] = SELECTION_ADJUSTING_TOOLS;
  private _readOnly: boolean;
  private _active: PageId | null = null;
  private session: GestureSession | null = null;
  /** id -> pages holding a mark with that id (and whether that mark is selectable); kept per changed page. */
  private readonly claims = new Map<string, Map<PageId, boolean>>();
  private txCounter = 0;
  private builder: TxBuilder | null = null;
  private selectionSnapshot: DocumentSelection | null = null;
  private historySnapshot: DocumentHistoryState | null = null;
  /** What `historyChange` last told (null: never; it would have said nothing can be undone). */
  private lastToldHistory: DocumentHistoryState | null = null;
  /** While a gesture is being settled, its end is held in `settledEnds`; see `settleGesture`. */
  private settling: GestureSession | null = null;
  private settledEnds: Array<() => void> = [];
  /** True while the events of a change are being fired; see `notify`. */
  private notifying = false;
  private readonly notifyQueue: Array<() => void> = [];

  constructor(options: AnnotationDocumentOptions = {}) {
    this._tool = options.tool ?? "select";
    this._style = options.style ?? DEFAULT_SHAPE_STYLE;
    this._textStyle = mergeTextStyle(DEFAULT_TEXT_TOOL_STYLE, options.textStyle);
    this._markerSettings = options.markerSettings
      ? mergeOwnMarkerSettings(null, options.markerSettings)
      : null;
    if (options.selectionAdjustingTools) {
      this.setSelectionAdjustingTools(options.selectionAdjustingTools);
    }
    this._readOnly = options.readOnly ?? false;
    this.history = new DocumentHistory(options.history);
    if (!this.history.keeps) HOST_OWNS_UNDO.add(this);
    this.now = options.now ?? Date.now;
    this.warnFn =
      options.warn ??
      ((m) => {
        if (typeof process !== "undefined" && process.env?.NODE_ENV === "production") return;
        console.warn(`[doodl] ${m}`);
      });
    for (const p of options.pages ?? []) this.definePage(p.id, p);
    if (options.initialShapes) {
      for (const [pageId, shapes] of options.initialShapes) {
        this.setPageShapes(pageId, shapes, { origin: "init" });
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Events
  // ---------------------------------------------------------------------------

  on<K extends DocumentEventName>(event: K, handler: DocumentEvents[K]): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(handler as unknown as Listener);
    return () => this.off(event, handler);
  }

  off<K extends DocumentEventName>(event: K, handler: DocumentEvents[K]): void {
    this.listeners.get(event)?.delete(handler as unknown as Listener);
  }

  /**
   * Call every listener of an event, each on its own: a listener that throws does
   * not stop the other listeners or the events after it, and its error is reported
   * asynchronously (see `reportListenerError`). As in the DOM, a listener removed
   * by an earlier listener of the same event is not called, and one added during
   * the event waits for the next.
   */
  private fire<K extends DocumentEventName>(
    event: K,
    ...args: Parameters<DocumentEvents[K]>
  ): void {
    const set = this.listeners.get(event);
    if (!set || set.size === 0) return;
    for (const fn of [...set]) {
      if (!set.has(fn)) continue;
      try {
        (fn as (...a: unknown[]) => void)(...args);
      } catch (error) {
        reportListenerError(error);
      }
    }
  }

  /**
   * Tell listeners of one event, through the queue (see `notify`): at once when no
   * set of events is running, else after it. The arguments are read now, at the
   * change. No event reaches a listener except through here or `notify`, so none can
   * arrive out of order or with a payload older than a change that came before it.
   */
  private emit<K extends DocumentEventName>(
    event: K,
    ...args: Parameters<DocumentEvents[K]>
  ): void {
    this.notify(() => this.fire(event, ...args));
  }

  private hasListeners(event: DocumentEventName): boolean {
    return (this.listeners.get(event)?.size ?? 0) > 0;
  }

  private warn(key: string, message: string): void {
    if (this.warned.has(key)) return;
    this.warned.add(key);
    this.warnFn(message);
  }

  // ---------------------------------------------------------------------------
  // Pages
  // ---------------------------------------------------------------------------

  /**
   * Register a page (or update its size). The first page becomes the active page. Marks of
   * a loaded state that were held for this page (that name it) are placed on it now (a
   * host sync: no history), and only those.
   */
  definePage(id: PageIdInput, size: PageSize): void {
    const pageId = toPageId(id);
    this.pages.set(pageId, { id: pageId, width: size.width, height: size.height });
    if (this._active === null) this.setActivePage(pageId);
    this.placeHeld(pageId);
  }

  private placeHeld(pageId: PageId): void {
    if (this.held.length === 0) return;
    // only the marks held for this page: the ones that name it, and the ones a load held
    // for it through `options.pageId`. Marks that name no page and were loaded with no
    // page to go to stay held (a lazy host defines its pages one at a time, so a page
    // defined later takes nothing it was not named for).
    const takes = (h: HeldMark): boolean => h.page === pageId;
    const place = this.held.filter(takes).map((h) => h.shape);
    if (place.length === 0) return;
    this.held = this.held.filter((h) => !takes(h));
    const have = new Set(this.getPageShapes(pageId).map((s) => s.id));
    const fresh = place.filter((s) => !have.has(s.id));
    this.setPageShapes(pageId, [...this.getPageShapes(pageId), ...fresh], { origin: "host" });
  }

  /** The registered pages, then the pages that only hold marks (a removed page keeps its marks). */
  private knownPageIds(): PageId[] {
    const all = [...this.pages.keys()];
    for (const [pid, list] of this.store) {
      if (!this.pages.has(pid) && list.length > 0) all.push(pid);
    }
    return all;
  }

  /**
   * Unregister a page. Its marks and the history stay (so re-registering the page
   * restores everything) unless `discardShapes` is set, which empties the page as a
   * host sync (no history) and forgets it.
   */
  removePage(id: PageIdInput, options: { discardShapes?: boolean } = {}): void {
    const pageId = toPageId(id);
    this.pages.delete(pageId);
    if (options.discardShapes) {
      // the page is going for good: a gesture on it is cancelled, not settled (no entry
      // for marks that are about to be forgotten)
      if (this.session?.pageId === pageId) this.session.cancel();
      this.setPageShapes(pageId, [], { origin: "host" });
      // the page's marks are gone for good: its patches leave the history too
      if (this.history.dropPage(pageId)) {
        this.emit("historyChange", this.toldHistory(this.historyState()));
      }
      this.store.delete(pageId);
      // the version entry stays: a page version only ever increases, so a view
      // that saw version N never sees N again for different content
      this.pendingPings.delete(pageId);
    }
    if (this._active === pageId) {
      const next = this.pages.keys().next();
      this.setActivePage(next.done ? null : next.value);
    }
  }

  getPageInfo(id: PageIdInput): PageInfo | undefined {
    return this.pages.get(toPageId(id));
  }

  /** Registered page ids, in registration order. */
  getPageIds(): PageId[] {
    return [...this.pages.keys()];
  }

  // ---------------------------------------------------------------------------
  // Shapes (read)
  // ---------------------------------------------------------------------------

  /** The page's marks. The array is replaced, never mutated, on every change. */
  getPageShapes(id: PageIdInput): readonly DocShape[] {
    return this.store.get(toPageId(id)) ?? EMPTY_SHAPES;
  }

  /** Bumps whenever the page's list is replaced. */
  getPageVersion(id: PageIdInput): number {
    return this.versions.get(toPageId(id)) ?? 0;
  }

  getAllShapes(): DocShape[] {
    const all: DocShape[] = [];
    for (const list of this.store.values()) all.push(...list);
    return all;
  }

  /**
   * The document as a `doodl.state` (the file format of `exportJSON`): the persisted
   * marks only (temporary ones, such as search highlights, are not part of a saved
   * drawing), in page order, in the same envelope `Doodl.getState` writes.
   *
   * `pageId` is optional on a saved mark. A document of exactly one registered page, and
   * no removed page that holds marks (the one a `Doodl` facade runs on), writes its
   * marks without it, so its file is the file `Doodl` writes today (unless it still
   * holds a mark that has no page, which makes it a several-page file); any other
   * document writes each mark's `pageId`, so a removed page's marks go back to it. Pass
   * `pageIds` to choose. Page sizes are not saved: a host defines its pages itself.
   * `createdAt` and `modifiedAt` are both the time of the call.
   *
   * Every page that holds marks is written, registered or not (a removed page keeps its
   * marks), registered pages first. Marks that were loaded with no page to be on (held, see
   * `setState`) are written back as they were loaded, each where it stood in the file (after
   * as many marks as preceded it there, as far as the document still has them). One
   * exception: a mark held for `options.pageId` of the load (it named no page) is written
   * with that page when the file names pages, so a later load puts it back there.
   */
  getState(options: { pageIds?: boolean } = {}): DrawingState {
    const known = this.knownPageIds();
    // while any mark is held the file is not a one-page file: the marks placed keep their
    // pageId, or a later load could not tell their pages. The file is bare only when
    // exactly one page is registered, no other page holds marks (`known` also counts a
    // removed page that does; the load rule counts registered pages) and nothing is held.
    const withPageId =
      options.pageIds ??
      !(this.pages.size === 1 && known.length === 1 && this.held.length === 0);
    const shapes: DrawShape[] = [];
    for (const pid of known) {
      for (const shape of this.getPageShapes(pid)) {
        if (!isPersisted(shape.behavior)) continue;
        if (withPageId) shapes.push(shape);
        else {
          const { pageId: _page, ...bare } = shape;
          shapes.push(bare as DrawShape);
        }
      }
    }
    // held marks go back where they stood in the file: after as many marks as preceded them
    let all = shapes;
    if (this.held.length > 0) {
      // a mark held through `options.pageId` names its page when the file names pages (a
      // mark that named its own page is written byte for byte). "Names no page" is the
      // load's test: anything but a string or a number (`null` included) counts as none.
      const out = (m: HeldMark): DrawShape => {
        const named = (m.shape as { pageId?: unknown }).pageId;
        const namesPage = typeof named === "string" || typeof named === "number";
        return withPageId && m.page !== null && !namesPage
          ? ({ ...m.shape, pageId: m.page } as DrawShape)
          : m.shape;
      };
      all = [];
      let h = 0;
      for (let i = 0; i <= shapes.length; i++) {
        while (h < this.held.length && this.held[h]!.at <= i) all.push(out(this.held[h++]!));
        if (i < shapes.length) all.push(shapes[i]!);
      }
    }
    const now = new Date(this.now()).toISOString();
    return makeEnvelope(all, { createdAt: now, modifiedAt: now });
  }

  /** `getState()` as JSON text (what `Doodl.exportJSON` writes for one page). */
  exportJSON(options: { pageIds?: boolean } = {}): string {
    return JSON.stringify(this.getState(options), null, 2);
  }

  /**
   * Load a saved `doodl.state`, read like `Doodl.setState`: an earlier file is converted,
   * invalid marks are dropped (and warned about), a file from a newer doodl throws a
   * `StateError`, and the bounds policy is not applied.
   *
   * Each mark goes to the page its `pageId` names. A mark that names none goes to
   * `options.pageId`, else to the only page of a document that has exactly one
   * registered page now. A mark that names a page that is not defined here, or that has
   * no page to go to, is held (counted in `unplaced`): it is not drawn, not selectable
   * and not in the history, and `getState` writes it back as it was loaded, in its place.
   * `definePage` places the marks held for the page it defines, and only those: a host
   * that defines its pages one at a time never gets another page's marks (its file loses
   * nothing). A mark that names no page is held for `options.pageId` when that page is
   * not defined yet, and placed when it is; with neither an option nor one page it stays
   * held until the next load. To have such marks drawn, define the page before loading,
   * or load with `{ pageId }`. A load replaces the held marks wholesale.
   * On every page that holds marks the persisted marks are replaced by the loaded ones
   * and the temporary ones stay (a loaded mark wins over a temporary one with its id).
   * The whole load is one host sync (`setShapesByPage`: `origin: "host"`, no history, the
   * selection of surviving marks kept, one event set, nothing fired when nothing
   * changes), so a gesture on a page is committed first.
   */
  setState(
    state: unknown,
    options: { pageId?: PageIdInput } = {}
  ): { version: number; dropped: number; unplaced: number } {
    const read = readState(state);
    return this.loadState(read.state, read.version, read.dropped, options);
  }

  /** `setState` of a JSON text (as `Doodl.importJSON`); `StateError` for text that is not JSON. */
  importJSON(
    json: string,
    options: { pageId?: PageIdInput } = {}
  ): { version: number; dropped: number; unplaced: number } {
    const read = readStateJSON(json);
    return this.loadState(read.state, read.version, read.dropped, options);
  }

  private loadState(
    state: DrawingState,
    version: number,
    dropped: number,
    options: { pageId?: PageIdInput }
  ): { version: number; dropped: number; unplaced: number } {
    if (dropped > 0) {
      this.warnFn(`state: ${dropped} invalid shape${dropped === 1 ? "" : "s"} left out`);
    }
    const known = this.knownPageIds();
    // "the only page" counts registered pages: a removed page that still holds marks does not
    const only = this.pages.size === 1 ? this.pages.keys().next().value : undefined;
    const fallback = options.pageId !== undefined ? toPageId(options.pageId) : only;
    const loaded = new Map<PageId, DrawShape[]>();
    const held: HeldMark[] = [];
    let placed = 0;
    const into = (pid: PageId, shape: DrawShape): void => {
      const list = loaded.get(pid);
      if (list) list.push(shape);
      else loaded.set(pid, [shape]);
      placed++;
    };
    for (const shape of state.shapes) {
      const named = (shape as { pageId?: unknown }).pageId;
      const pid =
        typeof named === "string" || typeof named === "number" ? toPageId(named) : fallback;
      // A mark that names a page goes to that page, if it is defined here; a mark that
      // names none goes to `options.pageId`, else to the only registered page. A mark whose
      // page is not defined stays held: a host that defines its pages one at a time must
      // not get another page's marks.
      if (pid !== undefined && known.includes(pid)) into(pid, shape);
      else {
        // no page to be on: kept where it stands in the file (after `placed` marks),
        // placed when `definePage` defines the page it is held for (the page it names, or
        // `options.pageId`), written back as it is
        held.push({ shape, page: pid ?? null, at: placed });
      }
    }
    const unplaced = held.length;
    // a load replaces the held marks wholesale, and every page that holds marks
    const entries: [PageId, DrawShape[]][] = [];
    for (const pid of known) {
      const mine = loaded.get(pid) ?? [];
      const ids = new Set(mine.map((s) => s.id));
      const kept = this.getPageShapes(pid).filter((s) => !isPersisted(s.behavior) && !ids.has(s.id));
      entries.push([pid, [...mine, ...kept]]);
    }
    this.held = held;
    this.setShapesByPage(entries, { origin: "host" });
    return { version, dropped, unplaced };
  }

  getShape(id: string): DocShape | undefined {
    const pid = this.pageOf(id);
    return pid === undefined ? undefined : this.getPageShapes(pid).find((s) => s.id === id);
  }

  /** The page a mark is on. */
  pageOf(id: string): PageId | undefined {
    return this.claim(id)?.pageId;
  }

  /** The page that owns an id: a selectable mark wins over backdrop duplicates, else the first page. */
  private claim(id: string): { pageId: PageId; selectable: boolean } | undefined {
    const pages = this.claims.get(id);
    if (!pages) return undefined;
    let first: PageId | undefined;
    for (const [pageId, selectable] of pages) {
      if (selectable) return { pageId, selectable: true };
      first ??= pageId;
    }
    return first === undefined ? undefined : { pageId: first, selectable: false };
  }

  /** Re-register the ids of one changed page (cost: that page's marks, not the document's). */
  private reindexPage(pageId: PageId, oldList: readonly DocShape[], newList: readonly DocShape[]): void {
    for (const s of oldList) {
      const pages = this.claims.get(s.id);
      if (!pages) continue;
      pages.delete(pageId);
      if (pages.size === 0) this.claims.delete(s.id);
    }
    for (const s of newList) {
      let pages = this.claims.get(s.id);
      if (!pages) {
        pages = new Map();
        this.claims.set(s.id, pages);
      }
      const selectable = isSelectable(s.behavior);
      if (selectable) {
        for (const [other, otherSelectable] of pages) {
          if (other !== pageId && otherSelectable) {
            this.warn(
              `dup:${s.id}`,
              `duplicate selectable shape id "${s.id}" on pages ${other} and ${pageId}; ids must be unique per document`
            );
          }
        }
      }
      pages.set(pageId, (pages.get(pageId) ?? false) || selectable);
    }
  }

  private filterSelectable(ids: readonly string[], warnUnknown = false): string[] {
    const out: string[] = [];
    for (const id of ids) {
      const e = this.claim(id);
      if (e?.selectable) {
        if (!out.includes(id)) out.push(id);
      } else if (warnUnknown) {
        this.warn(`sel:${id}`, `select(): "${id}" is not a selectable mark in this document; dropped`);
      }
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // Tool, style, readOnly, active page
  // ---------------------------------------------------------------------------

  get tool(): DrawTool {
    return this._tool;
  }

  setTool(tool: DrawTool): void {
    if (tool === this._tool) return;
    // Changing tool finishes an open polygon (3+ points) or drops it.
    if (this.session?.multiClick) this.session.commit();
    this._tool = tool;
    this.emit("toolChange", tool);
  }

  get style(): ShapeStyle {
    return this._style;
  }

  setStyle(style: ShapeStyle): void {
    if (style === this._style) return;
    this._style = style;
    this.emit("styleChange", style);
  }

  /** The text style for new text. The same object is returned until it changes. */
  get textStyle(): Readonly<TextStyle> {
    return this._textStyle;
  }

  /**
   * Change the text style for new text (font family, size, weight, style, alignment,
   * colour, opacity), as `Doodl.setTextStyle` does: a partial merged into the current
   * style, invalid values ignored, `color: undefined` making new text follow the fill
   * again. It never touches marks already placed (change those with `updateShapes`).
   * Fires `textStyleChange` only when something changed.
   */
  setTextStyle(style: Partial<TextStyle>): void {
    const prev = this._textStyle;
    const next = mergeTextStyle(prev, style);
    const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
    if (![...keys].some((k) => prev[k as keyof TextStyle] !== next[k as keyof TextStyle])) return;
    this._textStyle = next;
    this.emit("textStyleChange", next);
  }

  /**
   * The marker fields (how text highlights look) this document sets itself, or
   * `null` when it sets none (`null` is the one value for "follow the default", here,
   * in the setter and in the event). Only its own fields are stored: every other
   * field is the page-wide default (`setMarkerSettings` of the package) as it is
   * when drawing, so a later change of that default shows. The view puts these
   * fields in the render context for each render, and the painter resolves them over
   * the default. The same object is returned until they change.
   */
  get markerSettings(): OwnMarkerSettings | null {
    return this._markerSettings;
  }

  /**
   * Set this document's own marker fields: a finite number sets a field, `null`
   * for a field makes it follow the default again, and `null` for all of it clears
   * every field (anything else is ignored). Redraws every view, then fires
   * `markerSettingsChange` with the own fields (`null` when none are left),
   * when something changed. Other documents are not affected.
   */
  setMarkerSettings(settings: MarkerSettingsInput | null): void {
    const prev = this._markerSettings;
    const next = settings === null ? null : mergeOwnMarkerSettings(prev, settings);
    if (MARKER_KEYS.every((k) => prev?.[k] === next?.[k])) return;
    this._markerSettings = next;
    this.invalidate([...this.views.keys()]);
    this.emit("markerSettingsChange", next);
  }

  /**
   * The drawing tools that adjust the selection, on every page (the
   * `selectionAdjustingTools` option). The same frozen array is returned until it is set.
   */
  get selectionAdjustingTools(): readonly CanvasDrawTool[] {
    return this._adjustingTools;
  }

  /**
   * Change them: every view's handles and cursor follow at once, its presses from the next
   * one on (a press under way stays with what took it). Fires no event.
   */
  setSelectionAdjustingTools(tools: readonly CanvasDrawTool[]): void {
    this._adjustingTools = Object.freeze(tools.filter((tool) => CANVAS_DRAW_TOOLS.includes(tool)));
    this.invalidate([...this.views.keys()]);
  }

  get readOnly(): boolean {
    return this._readOnly;
  }

  setReadOnly(readOnly: boolean): void {
    if (readOnly === this._readOnly) return;
    this._readOnly = readOnly;
    if (readOnly) this.session?.cancel();
    this.emit("readOnlyChange", readOnly);
  }

  /**
   * The page the person works on: the page of the last pointerdown, else the page
   * of the selection (when a mark is selected programmatically), else set by the host.
   * The first registered page is active until something else is.
   */
  get activePageId(): PageId | null {
    return this._active;
  }

  setActivePage(id: PageIdInput | null): void {
    if (this.setActiveSilent(id === null ? null : toPageId(id))) this.emitActiveChange();
  }

  /** Change the active page without emitting; returns whether it changed. */
  private setActiveSilent(next: PageId | null): boolean {
    if (next === this._active) return false;
    this._active = next;
    return true;
  }

  private emitActiveChange(): void {
    this.emit("activePageChange", this._active);
    // In per-page mode the next undo/redo depends on the active page.
    if (this.history.mode === "per-page") {
      this.emit("historyChange", this.toldHistory(this.historyState()));
    }
  }

  // ---------------------------------------------------------------------------
  // Selection
  // ---------------------------------------------------------------------------

  /**
   * The selection, as ids in selection order and grouped by page. The same object
   * is returned until the selection changes, so it works as a `useSyncExternalStore`
   * snapshot. Read-only.
   */
  getSelection(): DocumentSelection {
    const fresh = makeSelection(this.selection.ids(), (id) => this.pageOf(id));
    if (this.selectionSnapshot && sameSelection(this.selectionSnapshot, fresh)) {
      return this.selectionSnapshot;
    }
    this.selectionSnapshot = fresh;
    return fresh;
  }

  isSelected(id: string): boolean {
    return this.selection.has(id);
  }

  /**
   * Select marks. Ids not in the document (or not selectable) are dropped with a
   * development warning. Marks may be on unmounted pages. A non-empty result makes
   * the page of its last mark the active page (unless `keepActive`).
   */
  select(
    ids: readonly string[],
    options: { mode?: SelectMode; origin?: string; keepActive?: boolean } = {}
  ): void {
    const valid = this.filterSelectable(ids, true);
    const before = this.selection.ids();
    const changed = this.selection.apply(valid, options.mode ?? "replace");
    let activeChanged = false;
    const last = valid[valid.length - 1];
    if (last !== undefined && !options.keepActive) {
      const pid = this.pageOf(last);
      if (pid !== undefined) activeChanged = this.setActiveSilent(pid);
    }
    if (changed) this.emitSelection(before, options.origin ?? "host");
    if (activeChanged) this.emitActiveChange();
  }

  clearSelection(origin = "host"): boolean {
    const before = this.selection.ids();
    if (!this.selection.clear()) return false;
    this.emitSelection(before, origin);
    return true;
  }

  /** Select every selectable mark on a page (default: the active page). */
  selectAll(options: { pageId?: PageIdInput; origin?: string } = {}): boolean {
    const pid = options.pageId !== undefined ? toPageId(options.pageId) : this._active;
    if (pid === null) return false;
    const ids = this.getPageShapes(pid)
      .filter((s) => isSelectable(s.behavior))
      .map((s) => s.id);
    if (ids.length === 0) return false;
    const before = this.selection.ids();
    const changed = this.selection.replace(ids);
    if (changed) this.emitSelection(before, options.origin ?? "user");
    return changed;
  }

  /**
   * Apply a pointer press to the selection (rules 2 to 4) and make its page active.
   * Returns true when the selection changed.
   */
  click(target: ClickTarget, options: ClickOptions = {}): boolean {
    let pageId: PageId | undefined;
    let resolved: ClickTarget = target;
    if (target.kind === "shape") {
      const e = this.claim(target.id);
      if (!e) return false;
      pageId = e.pageId;
      // A backdrop (non-selectable) mark is not a target: the press lands on the paper under it.
      if (!e.selectable) resolved = { kind: "paper", pageId: e.pageId };
    } else if (target.kind === "paper") {
      pageId = toPageId(target.pageId);
    }
    const before = this.selection.ids();
    const changed = applyClick(this.selection, resolved, options);
    const activeChanged = pageId !== undefined && this.setActiveSilent(pageId);
    if (changed) this.emitSelection(before, "user");
    if (activeChanged) this.emitActiveChange();
    return changed;
  }

  /** Redraw the affected views first, then tell listeners (the active page is already updated). */
  private emitSelection(before: string[], origin: string): void {
    const sel = this.getSelection();
    this.invalidate(this.pagesOfIdDiff(before, sel.ids));
    this.emit("selectionChange", { ...sel, origin });
  }

  private pagesOfIdDiff(a: readonly string[], b: readonly string[]): PageId[] {
    const sa = new Set(a);
    const sb = new Set(b);
    const pages = new Set<PageId>();
    for (const id of sa) if (!sb.has(id)) this.addPage(pages, id);
    for (const id of sb) if (!sa.has(id)) this.addPage(pages, id);
    return [...pages];
  }

  private addPage(into: Set<PageId>, id: string): void {
    const pid = this.pageOf(id);
    if (pid !== undefined) into.add(pid);
  }

  // ---------------------------------------------------------------------------
  // Mutations
  // ---------------------------------------------------------------------------

  /**
   * Run edits as one transaction: one history entry, one `shapesChange` per page
   * and one `change` event, even across pages. Returns the transaction, or null
   * when nothing changed or the document is read-only (unless `bypassReadOnly`).
   * Throwing inside `fn` discards the edits.
   *
   * During a gesture that edits existing marks (a move, a resize, a vertex edit), a
   * transaction that touches one of those marks settles the gesture first: the gesture
   * so far is committed as its own step (end reason `"settled"`, the lock is free), and
   * the transaction is applied after it. The settled step has its own origin,
   * `"settle"`, on its events and transaction. On a mark the gesture moved, only the
   * fields the transaction changed (the mark before to after, as the builder saw it)
   * are laid over the settled mark, so the move survives: dragging `a` to x 40 and a
   * transaction that sets its width gives x 40 and the new width, as `updateShapes`
   * does; both compose by field. A field the transaction changed that the gesture
   * also changed takes the transaction's value. A removal removes the mark. A
   * transaction that touches none of the gesture's marks leaves it running. The
   * gesture's `gestureChange(null, "settled")` fires after the transaction's own events.
   * Called inside another transaction's function it joins that transaction's fate.
   */
  transact(
    label: string,
    fn: (tx: TransactionBuilder) => void,
    options: TransactOptions = {}
  ): DocumentTransaction | null {
    const origin = options.origin ?? "user";
    if (this.builder) {
      fn(this.builder);
      return null;
    }
    if (this._readOnly && !options.bypassReadOnly) return null;
    const builder = this.newBuilder();
    this.builder = builder;
    try {
      fn(builder);
    } finally {
      this.builder = null;
    }
    let staging = builder.staging;
    let finished = staging.finish();
    // A transaction that touches a mark a running gesture is editing settles the gesture
    // first, as its own step. The edits were staged against the marks as they were, so
    // they are applied again over the settled ones: of a mark that was changed, only the
    // fields the transaction changed (before to after), so the move survives.
    const g = this.session;
    const edited = g && this.editedIds(g);
    let settled = false;
    if (g && edited && finished.patches.some((p) => p.pageId === g.pageId && edited.has(p.id))) {
      this.settleGesture(g);
      settled = true;
      staging = this.newStaging();
      for (const p of finished.patches) {
        const current = staging.get(p.id, p.pageId);
        if (p.after === null) staging.remove(p.id, p.pageId);
        else if (current) {
          staging.update(p.before ? overlayChanges(current, p.before, p.after) : p.after, p.pageId);
        } else staging.add(p.pageId, p.after);
      }
      finished = staging.finish();
    }
    try {
      return this.runStaged(
        staging,
        {
          label,
          origin,
          record: options.history !== false,
          assignId: true,
          coalesceKey: options.coalesceKey,
          trackAll: options.trackAll,
          selection: builder.selection?.ids(),
        },
        finished
      ).tx;
    } finally {
      if (settled) this.announceSettled();
    }
  }

  /**
   * Host sync of one page's marks. Records no history by default, keeps the
   * selection for ids that still exist, and does nothing (no event) when the list
   * is structurally the same. Marks keep their identity when unchanged.
   * Allowed in read-only documents.
   *
   * A sync during a gesture (develop's rule 6): when it would change the page of a
   * gesture that is changing marks of that page (a move, a resize, a vertex edit: its
   * preview holds marks the page already has), the gesture so far is committed first,
   * as its own transaction and history entry (events and all, origin `"settle"`), and
   * then the sync is applied. A mark the sync removes is left out of that commit: no
   * step for a mark that is about to be gone (and none at all when every mark of the
   * gesture goes). The gesture ends with the reason `"settled"` and the lock is free,
   * so the view can start another from the current pointer if it is still down.
   * Nothing else disturbs a gesture: a sync that changes nothing, a sync of another
   * page, and a gesture that only adds a mark (a draw, a polygon under way, a text
   * selection drag), which has no change to the page yet.
   *
   * It is `setShapesByPage` of one page.
   */
  setPageShapes(
    id: PageIdInput,
    shapes: readonly DrawShape[],
    options: SetPageShapesOptions = {}
  ): boolean {
    return this.setShapesByPage([[id, shapes]], options);
  }

  /**
   * Host sync of several pages' marks as ONE change: each listed page's marks are
   * replaced as `setPageShapes` does (no history unless `history: true`, the selection
   * of surviving marks kept, nothing for a page that is structurally the same), and the
   * events are those of one change: `shapesChange` for each page that changed, then one
   * `change`, one `stateChange`, `selectionChange` if the selection changed. So a host
   * that saves on `stateChange` never sees a half-loaded document. With
   * `replaceUnlisted`, a page the entries do not list is emptied. A running gesture is
   * settled first when the sync would change its page (see `setPageShapes`).
   */
  setShapesByPage(
    entries: Iterable<readonly [PageIdInput, readonly DrawShape[]]>,
    options: SetPageShapesOptions & { replaceUnlisted?: boolean } = {}
  ): boolean {
    // a page listed twice: the last entry for it wins (collapsed here, because the
    // staging compares each list against the stored marks, not against an earlier entry)
    const byPage = new Map<PageId, readonly DrawShape[]>();
    for (const [id, shapes] of entries) byPage.set(toPageId(id), shapes);
    const list = [...byPage];
    const build = (): Staging => {
      const staging = this.newStaging();
      const listed = new Set<PageId>();
      for (const [pid, shapes] of list) {
        listed.add(pid);
        this.stageSync(staging, pid, shapes);
      }
      if (options.replaceUnlisted) {
        for (const pid of this.store.keys()) if (!listed.has(pid)) this.stageSync(staging, pid, []);
      }
      return staging;
    };
    let staging = build();
    let finished = staging.finish();
    let settled = false;
    const g = this.session;
    if (g && this.editedIds(g) && finished.pages.has(g.pageId)) {
      // the marks this sync removes are not committed: no step for a mark about to be gone
      const gone = new Set(
        finished.patches.filter((p) => p.after === null && p.pageId === g.pageId).map((p) => p.id)
      );
      this.settleGesture(g, gone);
      settled = true;
      staging = build();
      finished = staging.finish();
    }
    const record = options.history === true;
    // a host change in between ends a nudge burst: the next nudge is its own entry.
    // Done before the commit so a throwing listener cannot skip it; `finish()` only
    // reads, and a sync changes shapes exactly when a page list changes.
    if (finished.pages.size > 0) this.history.breakCoalescing();
    try {
      return this.runStaged(
        staging,
        { label: "Sync", origin: options.origin ?? "host", record, assignId: record },
        finished
      ).changed;
    } finally {
      if (settled) this.announceSettled();
    }
  }

  /**
   * The ids of the existing marks a running gesture is editing (its preview holds
   * them and its page has them), or null when it edits none: a draw, a polygon under
   * way, a text selection drag only add.
   */
  private editedIds(g: GestureSession): Set<string> | null {
    const onPage = new Set(this.getPageShapes(g.pageId).map((s) => s.id));
    const edited = new Set(g.shapes.filter((s) => onPage.has(s.id)).map((s) => s.id));
    return edited.size > 0 ? edited : null;
  }

  /** The edits that make a page hold `shapes`, in their order, added to a staging. */
  private stageSync(staging: Staging, pid: PageId, shapes: readonly DrawShape[]): void {
    const order: string[] = [];
    const seen = new Set<string>();
    for (const s of shapes) {
      if (seen.has(s.id)) {
        this.warn(`dupsync:${pid}:${s.id}`, `setPageShapes(${pid}): duplicate id "${s.id}" ignored`);
        continue;
      }
      seen.add(s.id);
      order.push(s.id);
      if (staging.find(s.id, pid)) staging.update(s, pid);
      else staging.add(pid, s, false);
    }
    for (const existing of this.getPageShapes(pid)) {
      if (!seen.has(existing.id)) staging.remove(existing.id, pid);
    }
    staging.setOrder(pid, order);
  }

  /**
   * Update several marks, on any pages, as ONE transaction (a style bar restyling a
   * selection, a text edit): one history entry, one `shapesChange` per touched page
   * and one `change`; the selection stays. Each update is merged into the mark as it
   * stands, so updates of one id apply in order. An unknown id is skipped, an update
   * cannot change a mark's id, type or page, and a call that changes no mark makes no
   * entry and fires nothing (the result is null, as it is for a read-only document).
   * Only tracked marks make an entry. The document does no bounds policy and reads no
   * text layer: a caller that needs either passes the finished mark as the update.
   *
   * An id that is on two pages (backdrops may repeat an id) updates the first match,
   * the page `pageOf` gives. If an update throws (a getter on the patch), the call
   * changes nothing, makes no entry and fires nothing; inside `transact` it joins that
   * transaction's fate (the outer function's throw discards it too).
   *
   * During a gesture that moves or edits a mark an update changes, the gesture is
   * settled first (see `transact`), and then the update is merged into the mark as
   * the gesture left it, so a restyle of a mark being moved keeps the move. A
   * `transact` that changes the same marks composes the same way, by field.
   */
  updateShapes(
    updates: readonly ShapeUpdate[],
    options: TransactOptions & { label?: string } = {}
  ): DocumentTransaction | null {
    // The marks are settled first, so an update lands on the marks as the gesture left
    // them (a restyle of a mark that is being moved keeps the move). Only an update that
    // changes a mark settles.
    const g = this.session;
    const edited = g && !this.builder && !this._readOnly ? this.editedIds(g) : null;
    let settled = false;
    if (g && edited && updates.some((u) => this.updateChangesEdited(u, edited))) {
      this.settleGesture(g);
      settled = true;
    }
    try {
      return this.transact(
        options.label ?? "Update",
        (tx) => {
          for (const { id, updates: patch } of updates) {
            const base = tx.get(id);
            if (!base) continue;
            tx.update({ ...base, ...patch, id, type: base.type, pageId: base.pageId } as DrawShape);
          }
        },
        options
      );
    } finally {
      if (settled) this.announceSettled();
    }
  }

  private updateChangesEdited(u: ShapeUpdate, edited: ReadonlySet<string>): boolean {
    const base = edited.has(u.id) ? this.getShape(u.id) : undefined;
    return !!base && !deepEqual(base, { ...base, ...u.updates, id: base.id, type: base.type, pageId: base.pageId });
  }

  /**
   * Remove the selected marks that may be deleted, across pages, as one transaction.
   * During a drag of those marks (a Delete with the pointer down) the drag so far is
   * settled as its own step first (see `transact`), so the drag and the delete are two
   * steps, in order, as with `createDoodl`; a gesture that touches none of them goes on.
   */
  deleteSelected(): boolean {
    if (this._readOnly) return false;
    const ids = this.selection.ids();
    if (ids.length === 0) return false;
    const tx = this.transact(
      "Delete",
      (b) => {
        for (const id of ids) {
          const s = b.get(id);
          if (s && isDeletable(s.behavior)) b.remove(id);
        }
      },
      { origin: "user", trackAll: true }
    );
    return tx !== null;
  }

  /**
   * Attach derived changes to the latest history entry (for example linked search
   * highlights for a new mark), so one undo removes both and one redo restores both.
   * Refused (false) for any id that is not the latest entry, including one already
   * undone. Amended patches bypass the tracked-only filter. Emits one `shapesChange`
   * per touched page carrying the same transaction id. A document made with
   * `history: false` has no entry to amend: always false, nothing changes.
   */
  amendTransaction(
    transactionId: number,
    patch: TransactionPatch | ((tx: TransactionBuilder) => void)
  ): boolean {
    const top = this.history.topUndo();
    if (!top || top.id !== transactionId) return false;
    const builder = this.newBuilder();
    if (typeof patch === "function") {
      patch(builder);
    } else {
      for (const a of patch.add ?? []) builder.add(a.pageId, a.shape);
      for (const u of patch.update ?? []) {
        if ("shape" in u) builder.update(u.shape, u.pageId);
        else builder.update(u);
      }
      for (const r of patch.remove ?? []) {
        if (typeof r === "string") builder.remove(r);
        else builder.remove(r.id, r.pageId);
      }
    }
    const selectionBefore = this.selection.ids();
    const { patches, pages } = builder.staging.finish();
    // nothing to amend: no shape changed and the patch did not touch the selection
    if (pages.size === 0 && !builder.selection) return true;
    this.applyPages(pages);
    const selChanged = this.selection.replace(
      this.filterSelectable(builder.selection?.ids() ?? selectionBefore)
    );
    this.history.amendLatest(transactionId, patches, this.selection.ids());
    this.flush({
      pageIds: [...pages.keys()],
      origin: "host",
      label: top.label,
      transactionId,
      selectionBefore: selChanged ? selectionBefore : null,
      historyChanged: true,
    });
    return true;
  }

  private newStaging(): Staging {
    return new Staging(
      (pid) => this.store.get(pid) ?? EMPTY_SHAPES,
      (id) => this.pageOf(id),
      (key, message) => this.warn(key, message)
    );
  }

  private newBuilder(): TxBuilder {
    return new TxBuilder(this.newStaging(), () => this.selection.ids());
  }

  private applyPages(pages: Map<PageId, DocShape[]>): void {
    for (const [pid, list] of pages) {
      this.reindexPage(pid, this.store.get(pid) ?? EMPTY_SHAPES, list);
      this.store.set(pid, list);
      this.versions.set(pid, (this.versions.get(pid) ?? 0) + 1);
    }
  }

  private runStaged(
    staging: Staging,
    o: {
      label: string;
      origin: string;
      record: boolean;
      assignId: boolean;
      coalesceKey?: string;
      trackAll?: boolean;
      selection?: string[];
    },
    finished: ReturnType<Staging["finish"]> = staging.finish()
  ): { tx: DocumentTransaction | null; changed: boolean } {
    const { patches, pages } = finished;
    const selectionBefore = this.selection.ids();
    if (pages.size === 0 && o.selection === undefined) return { tx: null, changed: false };
    this.applyPages(pages);
    const wanted = o.selection ?? selectionBefore;
    const selChanged = this.selection.replace(this.filterSelectable(wanted));
    const selectionAfter = this.selection.ids();

    let tx: DocumentTransaction | null = null;
    let historyChanged = false;
    if (patches.length > 0 && (o.assignId || o.record)) {
      tx = {
        id: ++this.txCounter,
        label: o.label,
        patches,
        selectionBefore,
        selectionAfter,
        pageIds: patchPageIds(patches),
        origin: o.origin,
        time: this.now(),
        coalesceKey: o.coalesceKey,
      };
      if (o.record) {
        const tracked = o.trackAll ? patches : patches.filter(isTrackedPatch);
        if (tracked.length > 0) {
          historyChanged =
            this.history.record({ ...tx, patches: tracked, pageIds: patchPageIds(tracked) }) !==
            null;
        }
      }
    }
    this.flush({
      pageIds: [...pages.keys()],
      origin: o.origin,
      label: o.label,
      transactionId: tx?.id ?? null,
      selectionBefore: selChanged ? selectionBefore : null,
      historyChanged,
    });
    return { tx, changed: pages.size > 0 || selChanged };
  }

  /**
   * Fire the events of one change. A change made from inside a listener (an undo from a
   * `historyChange` handler, an `amendTransaction` from `shapesChange`) is applied at
   * once, so the document is always consistent, but its events wait: they fire as their
   * own set, in the order the changes were made, after the running set is done. So every
   * set keeps the written order, and a listener of the outer change never sees the inner
   * one's events in the middle of it.
   */
  private notify(fire: () => void): void {
    if (this.notifying) {
      this.notifyQueue.push(fire);
      return;
    }
    this.notifying = true;
    try {
      fire();
      for (let i = 0; i < this.notifyQueue.length; i++) this.notifyQueue[i]!();
    } finally {
      this.notifyQueue.length = 0;
      this.notifying = false;
    }
  }

  /**
   * Emit the events of one commit: shapesChange per page, change once, stateChange,
   * selection, history (then `after`, which an undo or redo uses for `historyApplied`).
   * What each event carries is read now, at the change.
   */
  private flush(
    a: {
      pageIds: PageId[];
      origin: string;
      label: string | null;
      transactionId: number | null;
      selectionBefore: string[] | null;
      historyChanged: boolean;
    },
    after?: () => void
  ): void {
    const meta: ShapesChangeMeta = {
      origin: a.origin,
      label: a.label,
      transactionId: a.transactionId,
    };
    const touched = new Set(a.pageIds);
    if (a.selectionBefore) {
      for (const p of this.pagesOfIdDiff(a.selectionBefore, this.selection.ids())) {
        touched.add(p);
      }
    }
    this.invalidate([...touched]);
    const lists = a.pageIds.map((pid) => [pid, this.getPageShapes(pid)] as const);
    // the payload is built only when someone listens
    const state =
      a.pageIds.length > 0 && this.hasListeners("stateChange") ? this.getState() : null;
    const sel = a.selectionBefore ? this.getSelection() : null;
    const history = a.historyChanged ? this.toldHistory(this.historyState()) : null;
    this.notify(() => {
      for (const [pid, list] of lists) this.fire("shapesChange", pid, list, meta);
      if (a.pageIds.length > 0) {
        this.fire("change", {
          pageIds: a.pageIds,
          origin: a.origin,
          transactionId: a.transactionId,
        });
        if (state) this.fire("stateChange", state);
      }
      if (sel) this.fire("selectionChange", { ...sel, origin: a.origin });
      if (history) this.fire("historyChange", history);
      after?.();
    });
  }

  // ---------------------------------------------------------------------------
  // History
  // ---------------------------------------------------------------------------

  /** Entries that can be undone (the whole stack, whatever the mode). */
  get undoCount(): number {
    return this.history.undoCount;
  }

  /** Entries that can be redone. */
  get redoCount(): number {
    return this.history.redoCount;
  }

  /**
   * Undo/redo availability, labels and pages. The same object is returned until
   * something in it changes, so it works as a `useSyncExternalStore` snapshot.
   */
  historyState(): DocumentHistoryState {
    let fresh = this.history.state(
      this.history.mode === "per-page" ? (this._active ?? undefined) : undefined
    );
    // While a gesture runs undo and redo are refused, except that an open polygon can
    // take back its last click: `canUndo`/`canRedo` say so. The label and pages of the
    // last step are not what undo does now (it takes back a click, or is refused), so
    // they go too: no label (a take-back is no step and has no name), and the
    // gesture's own page for a take-back.
    const s = this.session;
    if (s) {
      fresh = {
        canUndo: s.canTakeBack,
        canRedo: false,
        undoLabel: null,
        redoLabel: null,
        undoPageIds: s.canTakeBack ? [s.pageId] : [],
        redoPageIds: [],
      };
    }
    if (this.historySnapshot && DocumentHistory.sameState(this.historySnapshot, fresh)) {
      return this.historySnapshot;
    }
    this.historySnapshot = fresh;
    return fresh;
  }

  /**
   * Whether `undo()` does something: while a gesture runs, only for an open polygon
   * (it takes back the last click); else, whether the history has an entry.
   */
  canUndo(pageId?: PageIdInput): boolean {
    const s = this.session;
    if (s) return s.canTakeBack;
    return this.history.canUndo(this.historyPage(pageId));
  }

  /** Whether `redo()` does something: never while a gesture runs. */
  canRedo(pageId?: PageIdInput): boolean {
    if (this.session) return false;
    return this.history.canRedo(this.historyPage(pageId));
  }

  /**
   * Revert the latest history entry (any page). In per-page mode, the latest entry
   * touching `pageId` (default: the active page); the whole entry is reverted.
   * While a polygon is open, take back its last click instead (on the first click the
   * polygon is dropped; no step, redo left alone: owner, 2026-12-07, "Remove the last
   * point"). Refused while any other gesture is running or in a read-only document. A
   * document made with `history: false` has nothing to undo or redo: false, nothing
   * changes (an open polygon still gives back its last click).
   */
  undo(pageId?: PageIdInput): boolean {
    const s = this.session;
    if (s) return !this._readOnly && s.takeBack();
    return this.applyHistory("undo", pageId);
  }

  redo(pageId?: PageIdInput): boolean {
    return this.applyHistory("redo", pageId);
  }

  clearHistory(): void {
    if (this.history.clear()) this.emit("historyChange", this.toldHistory(this.historyState()));
  }

  /** `historyChange` is about to tell `state`: remember what it told. */
  private toldHistory(state: DocumentHistoryState): DocumentHistoryState {
    this.lastToldHistory = state;
    return state;
  }

  /**
   * A gesture began or ended: when that changes what `canUndo`/`canRedo` say (an open
   * polygon can be undone, any other gesture cannot), `historyChange` tells it.
   */
  private tellHistoryIfChanged(): void {
    const now = this.historyState();
    const told = this.lastToldHistory;
    const changed = told
      ? told.canUndo !== now.canUndo || told.canRedo !== now.canRedo
      : now.canUndo || now.canRedo;
    if (changed) this.emit("historyChange", this.toldHistory(now));
  }

  private historyPage(pageId?: PageIdInput): PageId | undefined {
    if (this.history.mode !== "per-page") return undefined;
    return pageId !== undefined ? toPageId(pageId) : (this._active ?? undefined);
  }

  private applyHistory(kind: "undo" | "redo", pageId?: PageIdInput): boolean {
    if (this._readOnly || this.session) return false;
    const pid = this.historyPage(pageId);
    const tx = kind === "undo" ? this.history.takeUndo(pid) : this.history.takeRedo(pid);
    if (!tx) return false;

    const staging = this.newStaging();
    const patches = kind === "undo" ? [...tx.patches].reverse() : tx.patches;
    for (const p of patches) staging.restore(p, kind);
    const { pages } = staging.finish();

    const selectionBefore = this.selection.ids();
    this.applyPages(pages);
    const selChanged = this.selection.replace(
      this.filterSelectable(kind === "undo" ? tx.selectionBefore : tx.selectionAfter)
    );
    if (kind === "undo") this.history.pushRedo(tx);
    else this.history.pushUndo(tx);

    const pageIds = [...pages.keys()];
    this.flush(
      {
        pageIds,
        origin: kind,
        label: tx.label,
        transactionId: tx.id,
        selectionBefore: selChanged ? selectionBefore : null,
        historyChanged: true,
      },
      () => this.fire("historyApplied", { kind, label: tx.label, transactionId: tx.id, pageIds })
    );
    return true;
  }

  // ---------------------------------------------------------------------------
  // Gestures
  // ---------------------------------------------------------------------------

  /** The gesture in progress, if any. */
  get gesture(): DocumentGesture | null {
    return this.session;
  }

  /**
   * Start a gesture on a page. Refused (null) while another gesture runs, with one
   * exception: an open multi-click gesture (polygon) on another page is finished
   * first (3+ points) or dropped, then the new gesture starts (Q12).
   */
  beginGesture(pageId: PageIdInput, options: GestureOptions = {}): DocumentGesture | null {
    const pid = toPageId(pageId);
    const open = this.session;
    if (open && open.multiClick && open.pageId !== pid) open.commit();
    const info = this.lock.tryBegin(pid, options);
    if (!info) return null;
    const session = new GestureSession(info, {
      preview: (g) => this.emitPreview(g),
      cancel: (g) => this.endGesture(g, "cancel"),
      commit: (g, shapes, o, reason) => this.commitGesture(g, shapes, o, reason),
      style: () => this._style,
    }, new Set(this.getPageShapes(pid).map((s) => s.id)), options.takeBack);
    this.session = session;
    // working on a page makes it the active page, even when no click led here
    const activeChanged = this.setActiveSilent(pid);
    this.emit("gestureChange", { ...info });
    if (activeChanged) this.emitActiveChange();
    this.tellHistoryIfChanged();
    return session;
  }

  private emitPreview(g: GestureSession): void {
    this.emit("gesturePreview", {
      gestureId: g.id,
      pageId: g.pageId,
      kind: g.kind,
      shapes: g.shapes,
    });
    this.invalidate([g.pageId]);
  }

  private endGesture(g: GestureSession, reason: GestureEndReason): void {
    if (this.endGestureState(g, reason)) this.announceGestureEnd(g, reason);
  }

  /** End the gesture's state (inactive, lock freed, no session); false when it was not the running one. */
  private endGestureState(g: GestureSession, reason: GestureEndReason): boolean {
    if (this.session !== g) return false;
    g._deactivate(reason);
    this.lock.release(g.id);
    this.session = null;
    return true;
  }

  /** The preview is gone, the gesture has ended (and why); redraw its page. */
  private announceGestureEnd(g: GestureSession, reason: GestureEndReason): void {
    const announce = (): void => {
      if (g.shapes.length > 0) {
        this.emit("gesturePreview", {
          gestureId: g.id,
          pageId: g.pageId,
          kind: g.kind,
          shapes: EMPTY_SHAPES,
        });
      }
      this.emit("gestureChange", null, reason);
      this.invalidate([g.pageId]);
      this.tellHistoryIfChanged();
    };
    // a settled gesture gives way to a host change: its end is announced after that
    // change's own events (see `settleGesture`)
    // (only the end of the gesture being settled: another gesture that a listener of the
    // settled step starts and ends is announced in its own order)
    if (this.settling === g) this.settledEnds.push(announce);
    else announce();
  }

  /**
   * Settle a gesture because a host change touches its marks: commit what it holds as
   * its own step (origin "settle"), with its end announced later, by `announceSettled`,
   * after the host change has been applied and its events have fired, so a view that
   * restarts a drag from the `gestureChange` handler sees the synced marks. The lock is
   * free at once. `drop` are marks the host change removes (no step for them).
   */
  private settleGesture(g: GestureSession, drop?: ReadonlySet<string>): void {
    const outer = this.settling;
    this.settling = g;
    try {
      g._settle(drop);
    } finally {
      this.settling = outer;
    }
  }

  private announceSettled(): void {
    const ends = this.settledEnds;
    this.settledEnds = [];
    for (const announce of ends) announce();
  }

  private commitGesture(
    g: GestureSession,
    shapes: readonly DocShape[],
    options: GestureCommitOptions,
    reason: GestureEndReason
  ): DocumentTransaction | null {
    // The gesture is over first (a listener of the commit sees no gesture); the
    // commit is applied; then the gesture's end is announced, so its listeners see
    // the committed marks.
    if (!this.endGestureState(g, reason)) return null;
    const tx = this.commitGestureShapes(g, shapes, options, reason);
    this.announceGestureEnd(g, reason);
    return tx;
  }

  private commitGestureShapes(
    g: GestureSession,
    shapes: readonly DocShape[],
    options: GestureCommitOptions,
    reason: GestureEndReason
  ): DocumentTransaction | null {
    if (this._readOnly || shapes.length === 0) return null;
    const label = options.label ?? DEFAULT_GESTURE_LABELS[g.kind] ?? capitalise(g.kind);
    return this.transact(
      label,
      (tx) => {
        const added: string[] = [];
        for (const s of shapes) {
          if (tx.get(s.id)) {
            tx.update(s);
          } else if (g.knownIds.has(s.id)) {
            // the host removed this mark during the gesture: do not bring it back
            continue;
          } else {
            tx.add(g.pageId, s);
            added.push(s.id);
          }
        }
        const select = options.select ?? "new";
        if (select === "new") {
          if (added.length > 0) tx.select(added, "replace");
        } else if (select !== "keep") {
          tx.select(select, "replace");
        }
      },
      // a settled gesture is not the person's commit: a host that owns undo can tell it apart
      { origin: reason === "settled" ? "settle" : "user" }
    );
  }

  // ---------------------------------------------------------------------------
  // Views, locate and ping
  // ---------------------------------------------------------------------------

  /**
   * Attach a page view. Attaching and detaching never changes state or history.
   * A queued ping for the page is delivered on attach. Returns the detach function.
   */
  attachView(pageId: PageIdInput, view: DocumentPageView): () => void {
    const pid = toPageId(pageId);
    let set = this.views.get(pid);
    if (!set) {
      set = new Set();
      this.views.set(pid, set);
    }
    set.add(view);
    const queue = this.pendingPings.get(pid);
    if (queue && view.ping) {
      this.pendingPings.delete(pid);
      for (const p of queue) {
        const live = p.ids.filter((id) => this.pageOf(id) === pid);
        if (live.length > 0) {
          try {
            view.ping(pingTarget(live), p.options);
          } catch (error) {
            reportListenerError(error);
          }
        }
      }
    }
    try {
      view.invalidate?.();
    } catch (error) {
      reportListenerError(error);
    }
    return () => {
      const s = this.views.get(pid);
      s?.delete(view);
      if (s && s.size === 0) this.views.delete(pid);
    };
  }

  /** Number of views attached to a page. */
  viewCount(pageId: PageIdInput): number {
    return this.views.get(toPageId(pageId))?.size ?? 0;
  }

  private invalidate(pageIds: readonly PageId[]): void {
    for (const pid of pageIds) {
      const set = this.views.get(pid);
      if (!set) continue;
      for (const v of [...set]) {
        try {
          v.invalidate?.();
        } catch (error) {
          reportListenerError(error);
        }
      }
    }
  }

  /**
   * Ask the host to bring a mark into view: emits `locate { id, pageId, bounds }`,
   * optionally selects it and pings it. A ping for a page with no view yet is queued
   * and played when a view attaches. Returns false for an unknown id.
   */
  locate(
    id: string,
    options: { ping?: boolean | DocumentPingOptions; select?: boolean } = {}
  ): boolean {
    const pid = this.pageOf(id);
    if (pid === undefined) {
      this.warn(`loc:${id}`, `locate(): "${id}" is not in this document`);
      return false;
    }
    if (options.select) this.select([id], { origin: "host" });
    else this.setActivePage(pid);
    const shape = this.getShape(id);
    let bounds: Bounds | null = null;
    if (shape) {
      try {
        bounds = getShapeBounds(shape);
      } catch {
        bounds = null;
      }
    }
    this.emit("locate", { id, pageId: pid, bounds, ping: !!options.ping });
    if (options.ping) {
      this.ping(id, typeof options.ping === "object" ? options.ping : undefined);
    }
    return true;
  }

  /**
   * Ping a mark, or several, now if a view of its page is attached, else when
   * one attaches. The marks of one page play as one run (`timing`, `stagger`
   * and `order` of `DocumentPingOptions` apply within a page; each page plays
   * its own). Returns false when no id is in this document.
   */
  ping(target: string | readonly string[], options?: DocumentPingOptions): boolean {
    const byPage = new Map<PageId, string[]>();
    for (const id of typeof target === "string" ? [target] : new Set(target)) {
      const pid = this.pageOf(id);
      if (pid === undefined) continue;
      const list = byPage.get(pid);
      if (list) list.push(id);
      else byPage.set(pid, [id]);
    }
    if (byPage.size === 0) return false;
    for (const [pid, ids] of byPage) {
      const targets = [...(this.views.get(pid) ?? [])].filter((v) => v.ping);
      if (targets.length > 0) {
        for (const v of targets) {
          try {
            v.ping?.(pingTarget(ids), options);
          } catch (error) {
            reportListenerError(error);
          }
        }
        continue;
      }
      // Queued marks collapse: a later ping of a mark replaces its earlier one.
      const next = (this.pendingPings.get(pid) ?? [])
        .map((p) => ({ ...p, ids: p.ids.filter((id) => !ids.includes(id)) }))
        .filter((p) => p.ids.length > 0);
      next.push({ ids, options });
      if (next.length > MAX_PENDING_PINGS_PER_PAGE) next.shift();
      this.pendingPings.set(pid, next);
    }
    return true;
  }

  /** Pings waiting for a view (for tests and diagnostics). */
  pendingPingIds(pageId: PageIdInput): string[] {
    return (this.pendingPings.get(toPageId(pageId)) ?? []).flatMap((p) => p.ids);
  }

  // ---------------------------------------------------------------------------
  // Commands
  // ---------------------------------------------------------------------------

  /**
   * Run a command: `"delete"`, `"undo"`, `"redo"`, `"escape"`, `"selectAll"`,
   * `{ nudge: [dx, dy] }`. Returns true when the command did something (so a key
   * binder knows to swallow the key); false leaves it to the host.
   */
  command(command: DocumentCommand): boolean {
    return runDocumentCommand(this, command);
  }

  // ---------------------------------------------------------------------------
  // Convenience for the host
  // ---------------------------------------------------------------------------

  /** Marks of the selection on one page. */
  getSelectedOnPage(pageId: PageIdInput): DocShape[] {
    const pid = toPageId(pageId);
    return this.getPageShapes(pid).filter((s) => this.selection.has(s.id));
  }
}

function capitalise(s: string): string {
  return s.length === 0 ? s : s[0]?.toUpperCase() + s.slice(1);
}

/**
 * Create a document.
 *
 * Defaults: tool `"select"`, `DEFAULT_SHAPE_STYLE`, `readOnly: false`; history mode
 * `"document"` (one ordered stack), `maxEntries` 100, `coalesceMs` 800 (entries with
 * the same coalesce key, such as an arrow-key nudge burst, merge within that window);
 * the first registered page is the active page. Arrow nudges are 1 unit, 10 with Shift
 * (the key binder passes the step to `command({ nudge })`).
 */
export function createAnnotationDocument(
  options: AnnotationDocumentOptions = {}
): AnnotationDocument {
  return new AnnotationDocument(options);
}
