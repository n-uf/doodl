/**
 * Document model types
 *
 * The AnnotationDocument owns every mark of a multi-page document (each tagged
 * with its page), the one selection, tool and style, the active page, the one
 * gesture in progress, one undo history, and the events. It has no DOM.
 */

import type { DrawShape } from "../shapes/common/types/shape";
import type { MarkerSettings } from "../shapes/text-highlight/render";
import type { TextStyle } from "../shapes/text/types";
import type { CanvasDrawTool, DrawTool } from "../tools";
import type { DrawingState } from "../types/state";
import type { Bounds, Point } from "../types/geometry";
import type { ShapeStyle } from "../types/style";

/** The marker fields a document sets itself; the others follow the page-wide default. */
export type OwnMarkerSettings = Readonly<Partial<MarkerSettings>>;

/**
 * What can be given for the marker fields of a document: a number sets a field, `null`
 * makes it follow the default again (a value that is not a finite number is ignored).
 */
export type MarkerSettingsInput = { [K in keyof MarkerSettings]?: number | null };

// =============================================================================
// IDS AND RECORDS
// =============================================================================

/** Page identifier. PDF hosts use `String(pageNumber)`; APIs also accept a number. */
export type PageId = string;

/** A page id as callers may pass it (numbers are normalised with `String`). */
export type PageIdInput = PageId | number;

/** Normalise a page id input to a `PageId`. */
export function toPageId(id: PageIdInput): PageId {
  return typeof id === "number" ? String(id) : id;
}

/** Size of a page in page units. */
export interface PageSize {
  width: number;
  height: number;
}

/** A registered page. */
export interface PageInfo extends PageSize {
  id: PageId;
}

/** A shape record as the document stores it: always tagged with its page. */
export type DocShape = DrawShape & { pageId: PageId };

// =============================================================================
// TRANSACTIONS AND HISTORY
// =============================================================================

/**
 * One shape change inside a transaction.
 * `before === null` is an add, `after === null` is a remove, both set is an update.
 */
export interface ShapePatch {
  pageId: PageId;
  id: string;
  before: DocShape | null;
  after: DocShape | null;
  /** Position in the page's list (before-position, or after-position for an add). */
  index: number;
}

/** One history entry: a user action (gesture, command, burst, programmatic transact). */
export interface DocumentTransaction {
  /** Unique, increasing per document. Carried by `shapesChange`. */
  id: number;
  label: string;
  patches: ShapePatch[];
  selectionBefore: string[];
  selectionAfter: string[];
  /** Pages touched by the patches. */
  pageIds: PageId[];
  origin: string;
  /** Milliseconds (document clock) at commit. */
  time: number;
  /** Entries with the same key recorded in quick succession merge (nudge bursts). */
  coalesceKey?: string;
}

export type DocumentHistoryMode = "document" | "per-page";

export interface DocumentHistoryOptions {
  /** `"document"` (default): one ordered stack. `"per-page"`: undo/redo take a page id. */
  mode?: DocumentHistoryMode;
  /** Oldest entries are dropped beyond this many (default 100). */
  maxEntries?: number;
  /** Window for merging entries with the same `coalesceKey` (default 800 ms). */
  coalesceMs?: number;
}

/**
 * What the undo/redo buttons need. `doc.historyState()` returns the same object
 * until something here changes (stable for `useSyncExternalStore`).
 */
export interface DocumentHistoryState {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly undoLabel: string | null;
  readonly redoLabel: string | null;
  /** Pages the next undo changes. */
  readonly undoPageIds: readonly PageId[];
  /** Pages the next redo changes. */
  readonly redoPageIds: readonly PageId[];
}

// =============================================================================
// SELECTION
// =============================================================================

export type SelectMode = "replace" | "add" | "toggle";

/**
 * The document selection: ids in selection order, and the same ids grouped by page.
 * `doc.getSelection()` returns the same object until the selection changes (stable
 * for `useSyncExternalStore`); treat it as read-only.
 */
export interface DocumentSelection {
  readonly ids: readonly string[];
  readonly byPage: ReadonlyMap<PageId, readonly string[]>;
}

export interface DocumentSelectionChangeEvent extends DocumentSelection {
  /** Who caused it: `"user"`, `"host"`, `"undo"`, `"redo"`, or a caller string. */
  origin: string;
}

/** What a pointer press landed on (the page view or binder works this out). */
export type ClickTarget =
  | { kind: "shape"; id: string }
  /** Empty paper of a page. */
  | { kind: "paper"; pageId: PageIdInput }
  /** The root outside any page (the gap between pages, margins). */
  | { kind: "gap" }
  /** Outside the document root (side panel, toolbar): keeps the selection. */
  | { kind: "outside" };

export interface ClickOptions {
  /** Shift held: toggle the mark, keep the rest. */
  shift?: boolean;
  /**
   * When the press is on a mark that is already selected, keep the whole selection
   * (so a group can be dragged). The caller collapses it on release without a drag.
   */
  preserveGroup?: boolean;
}

// =============================================================================
// GESTURES
// =============================================================================

export interface GestureOptions {
  /** `"draw"`, `"move"`, `"resize"`, `"vertex"`, `"polygon"`, `"select"`, or a caller string. */
  kind?: string;
  /** Several clicks make one gesture (polygon). Defaults to `kind === "polygon"`. */
  multiClick?: boolean;
  /**
   * A multi-click gesture only: take back its last click, as `undo()` does while it is
   * open (owner, 2026-12-07, "Remove the last point"). The owner of the gesture does it
   * (on its first click it cancels the gesture) and says whether it did. With it the
   * open gesture can always be undone: `canUndo()` is true.
   */
  takeBack?: () => boolean;
}

export interface GestureInfo {
  id: number;
  pageId: PageId;
  kind: string;
  multiClick: boolean;
}

/**
 * Why a gesture ended:
 * - `"commit"`: it was committed (the pointer went up, the polygon was closed);
 * - `"cancel"`: it was cancelled (Escape, read-only, `cancel()`), nothing was recorded;
 * - `"settled"`: a change that did not come from the person touched the marks it was
 *   editing (a host sync of its page, or a host transaction on its marks), so the
 *   document committed it so far as its own step (origin `"settle"`) and freed the lock.
 *   The end is announced after the host change's own events, so the handler sees the
 *   synced marks. The pointer may still be down: a view that sees this reason starts a
 *   new gesture of the same kind on the next pointer move, on the marks as they are now,
 *   with the same selection.
 */
export type GestureEndReason = "commit" | "cancel" | "settled";

export interface GestureCommitOptions {
  label?: string;
  /**
   * Selection after the commit: `"new"` (default) selects the added marks, if any;
   * `"keep"` leaves it; or explicit ids.
   */
  select?: "new" | "keep" | readonly string[];
}

/** The gesture in progress. Owned by the document; the page view holds a handle. */
export interface DocumentGesture extends GestureInfo {
  readonly active: boolean;
  /** Clicks so far (multi-click gestures). */
  readonly points: readonly Point[];
  /** Working copies shown by the view. Never in history until commit. */
  readonly shapes: readonly DocShape[];
  /** Why it ended; `null` while it is active. */
  readonly endReason: GestureEndReason | null;
  /** Replace the working copies (new ids are adds, existing ids are updates). */
  setPreview(shapes: readonly DrawShape[]): void;
  /** Append a click (multi-click gestures). */
  addPoint(point: Point): void;
  /**
   * Commit as one transaction. A polygon with 3+ points is built from its points,
   * with fewer it is dropped. Returns null when nothing was committed.
   */
  commit(options?: GestureCommitOptions): DocumentTransaction | null;
  /** Drop the working copies and release the lock. */
  cancel(): void;
}

// =============================================================================
// EVENTS
// =============================================================================

export interface ShapesChangeMeta {
  origin: string;
  label: string | null;
  /**
   * Id of the commit (gesture end, command, undo/redo of that entry, amend).
   * `null` for host syncs that record no history.
   *
   * Amending from a listener: `amendTransaction(meta.transactionId, ...)` inside a
   * `shapesChange` listener emits a second `shapesChange` (and `change`) with the
   * same id, for the pages it touched; so one commit can fire `change` twice. A
   * host should amend only when `meta.origin === "user"` (a person's commit), never
   * for `"undo"`, `"redo"`, `"host"` or its own amend, or it will loop or amend the
   * wrong entry.
   */
  transactionId: number | null;
}

export interface DocumentChangeEvent {
  pageIds: PageId[];
  origin: string;
  transactionId: number | null;
}

export interface HistoryAppliedEvent {
  kind: "undo" | "redo";
  label: string;
  transactionId: number;
  /** Pages that actually changed (the host can scroll to the first). */
  pageIds: PageId[];
}

export interface GesturePreviewEvent {
  gestureId: number;
  pageId: PageId;
  kind: string;
  /** Working copy; empty when the gesture ended. Never written to history. */
  shapes: readonly DocShape[];
}

export interface LocateEvent {
  id: string;
  pageId: PageId;
  bounds: Bounds | null;
  ping: boolean;
}

/**
 * How several marks play a ping. The same union as `PingTiming` in the page-aware
 * line's `effects/ping-plan`, which joins develop with the ping port (stage 9); it
 * is written out here so the document does not reach outside its folder.
 */
type DocumentPingTiming = "together" | "sequence" | "lead";

/** The order several marks play in (see `DocumentPingTiming` for why it is local). */
type DocumentPingOrder = "reading" | "given";

/**
 * Develop's `PingOptions` has `type`, `duration` and `color`. The other fields (`fill`,
 * `reducedMotion`, `timing`, `stagger`, `order`) are from the ping port (the page-aware
 * line's `PingOptions`, which joins develop at stage 9).
 */
export interface DocumentPingOptions {
  type?: string;
  duration?: number;
  color?: [number, number, number];
  /** From the ping port: second colour for tints and glows (`PingOptions.fill`). */
  fill?: [number, number, number];
  /** From the ping port: hold an outline instead of motion (`PingOptions.reducedMotion`). */
  reducedMotion?: boolean;
  /**
   * From the ping port: how several marks play (`PingOptions.timing`). Applies within
   * each page: a view plays the marks of its own page.
   */
  timing?: DocumentPingTiming;
  /** From the ping port: gap in ms for `timing: "sequence"` (`PingOptions.stagger`). */
  stagger?: number;
  /** From the ping port: order of several marks on a page (`PingOptions.order`). */
  order?: DocumentPingOrder;
}

/**
 * The document's events.
 *
 * **Order.** For every change to the marks (a gesture, a transaction, a command, undo,
 * redo, an amend, a host sync or a load) the change is applied and recorded first, and
 * only then are the events fired, in this order: `shapesChange` (once per touched
 * page), `change`, `stateChange`, `selectionChange` (if the selection changed),
 * `historyChange` (if the history changed), and for undo and redo `historyApplied`.
 * So inside any handler `getPageShapes()`, `getSelection()` and `canUndo()` already show
 * the new state, an undo included. Views are invalidated before the first of them.
 * Per-move `gesturePreview` events during a gesture see no change yet. What an event
 * carries (the page's marks, the selection, the history state, the `stateChange`
 * payload) is read when the change is made.
 *
 * **A change made inside a listener** (an undo from `historyChange`, an
 * `amendTransaction` or a `select` from `shapesChange`) is applied at once, so the
 * document is always consistent, but its events wait: they fire as their own set, in
 * the order the changes were made, after the set that is running is done. A handler
 * of the first change therefore never gets the second one's events in the middle of
 * its own set. Every other event (`toolChange`, `styleChange`, `gesturePreview`,
 * `activePageChange`, ...) goes through the same queue: it fires at once when no set is
 * running, and waits for the running set when it is caused from a listener.
 *
 * **A gesture's end.** `gestureChange(null, reason)` fires after the gesture's commit
 * is applied and its events (the commit's own set) have fired, so a handler of the end
 * sees the committed marks. `doc.gesture` is already null in every handler of the commit.
 *
 * **When each fires.**
 * - `selectionChange` only when the ordered list of selected ids differs.
 * - `historyChange` whenever the history changed: an entry recorded (also one
 *   coalesced into the last), undone, redone, amended, cleared or dropped at the size
 *   limit; not only when `canUndo` or `canRedo` flips. A host sync or a load records
 *   nothing, so it fires none.
 * - A sync or load that leaves every mark structurally as it was fires nothing.
 *
 * **Listeners.** Each is called on its own. One that throws stops no other listener and
 * no later event, and the call that caused the change returns normally; the error is
 * reported with `reportError` (a throwing microtask where there is none: in Node a
 * throwing listener therefore becomes an uncaught exception, as an error thrown in a
 * DOM listener would reach `window.onerror`). As in the
 * DOM, a listener removed by an earlier listener of the same event is not called in
 * it, and a listener added during an event is not called for that event.
 */
export interface DocumentEvents {
  /** Once per commit per page. Never during a gesture. */
  shapesChange: (
    pageId: PageId,
    shapes: readonly DocShape[],
    meta: ShapesChangeMeta
  ) => void;
  /** Once per transaction, after the per-page `shapesChange` events. */
  change: (event: DocumentChangeEvent) => void;
  /**
   * Once per change to the marks, right after `change`, with the document as a
   * `doodl.state` (see `AnnotationDocument.getState`). The payload is built only
   * when someone listens, once per event whatever the number of listeners.
   */
  stateChange: (state: DrawingState) => void;
  selectionChange: (event: DocumentSelectionChangeEvent) => void;
  historyChange: (state: DocumentHistoryState) => void;
  historyApplied: (event: HistoryAppliedEvent) => void;
  toolChange: (tool: DrawTool) => void;
  styleChange: (style: ShapeStyle) => void;
  /** The text style for new text changed (`setTextStyle`). */
  textStyleChange: (style: Readonly<TextStyle>) => void;
  /**
   * This document's own marker fields changed (`setMarkerSettings`); `null` when it
   * has none left and follows the page-wide default for all of them.
   */
  markerSettingsChange: (settings: OwnMarkerSettings | null) => void;
  readOnlyChange: (readOnly: boolean) => void;
  activePageChange: (pageId: PageId | null) => void;
  /**
   * A gesture began (`gesture` is its info, no reason), or ended (`null` and the
   * reason, see `GestureEndReason`).
   */
  gestureChange: (gesture: GestureInfo | null, reason?: GestureEndReason) => void;
  /** Optional live working copy of a gesture, without history. */
  gesturePreview: (event: GesturePreviewEvent) => void;
  locate: (event: LocateEvent) => void;
}

export type DocumentEventName = keyof DocumentEvents;

// =============================================================================
// TRANSACTIONS API
// =============================================================================

/** The builder passed to `transact` and `amendTransaction`. */
export interface TransactionBuilder {
  /** Add a mark to a page (an existing id on that page is updated instead). */
  add(pageId: PageIdInput, shape: DrawShape): void;
  /**
   * Replace a mark by id (stays on its page). Returns false when the id is unknown.
   * Pass `pageId` to target that page's mark when ids repeat across pages (backdrop
   * marks); without it the shape's own `pageId`, then the document's owner of the id, is used.
   */
  update(shape: DrawShape, pageId?: PageIdInput): boolean;
  /** Remove a mark by id (on `pageId` when given). Returns false when the id is unknown. */
  remove(id: string, pageId?: PageIdInput): boolean;
  /** Read a mark as it stands inside the transaction (on `pageId` when given). */
  get(id: string, pageId?: PageIdInput): DocShape | undefined;
  /** Change the selection as part of the transaction (default mode `"replace"`). */
  select(ids: readonly string[], mode?: SelectMode): void;
}

export interface TransactOptions {
  /** Who made the change, reported on events (default `"user"`). */
  origin?: string;
  /** Record in history (default true). */
  history?: boolean;
  /** Merge with the previous entry that has the same key, within the coalesce window. */
  coalesceKey?: string;
  /**
   * Run even when the document is read-only (default false). Meant for hosts that
   * change the data themselves; people's edits never bypass `readOnly`.
   * `setPageShapes` and `amendTransaction` always bypass it.
   */
  bypassReadOnly?: boolean;
  /**
   * Record every patch in history, including untracked marks (anchored, staged and
   * the like). Default false: only tracked marks are undoable. A person's Delete
   * uses it, so deleting any mark can be undone.
   */
  trackAll?: boolean;
}

/** Declarative form of a transaction patch, for `amendTransaction`. */
export interface TransactionPatch {
  add?: readonly { pageId: PageIdInput; shape: DrawShape }[];
  /** A shape, or `{ pageId, shape }` to target that page's mark when ids repeat across pages. */
  update?: readonly (DrawShape | { pageId: PageIdInput; shape: DrawShape })[];
  /** An id, or `{ pageId, id }` to target that page's mark. */
  remove?: readonly (string | { pageId: PageIdInput; id: string })[];
}

export interface SetPageShapesOptions {
  /**
   * Record the sync as an undoable step (default false). Note: a sync that only
   * reorders marks records no patch (patches are per mark, not per position), so
   * undoing it does not restore the old order.
   */
  history?: boolean;
  /** Default `"host"`. */
  origin?: string;
}

// =============================================================================
// VIEWS
// =============================================================================

/**
 * What the document needs from a page view. Views attach and detach freely
 * (mount, unmount, zoom, virtualisation) without touching state or history.
 */
export interface DocumentPageView {
  /** The page's marks, selection or gesture preview changed: redraw. */
  invalidate?(): void;
  /**
   * Play the ping for a mark on this page: one id as a string, several marks
   * of this page as an array (played as one run, see `DocumentPingOptions`).
   */
  ping?(shapeId: string | readonly string[], options?: DocumentPingOptions): void;
}

// =============================================================================
// COMMANDS
// =============================================================================

export type DocumentCommand =
  | "delete"
  | "undo"
  | "redo"
  | "escape"
  | "selectAll"
  | { nudge: readonly [number, number] }
  /** Per-page history mode: undo/redo the latest entry that touches the page. */
  | { undo: PageIdInput }
  | { redo: PageIdInput };

// =============================================================================
// OPTIONS
// =============================================================================

export interface AnnotationDocumentOptions {
  pages?: readonly { id: PageIdInput; width: number; height: number }[];
  initialShapes?: Iterable<readonly [PageIdInput, readonly DrawShape[]]>;
  tool?: DrawTool;
  style?: ShapeStyle;
  /**
   * The text style for new text, read like `Doodl`'s `initialTextStyle` (a partial
   * over `DEFAULT_TEXT_TOOL_STYLE`; invalid values are ignored).
   */
  textStyle?: Partial<TextStyle>;
  /**
   * The marker fields this document sets for its text highlights (see
   * `AnnotationDocument.markerSettings`). Every field it does not set is the page-wide
   * default (`setMarkerSettings` of the package) as it is when drawing.
   */
  markerSettings?: MarkerSettingsInput;
  /**
   * The drawing tools that adjust the selection: with one of these active, a press on
   * the selection's handles or on a selected, editable mark resizes or moves it, exactly
   * as the Select tool would, and the tool stays active. With any other drawing tool, a
   * press always draws, and the selection shows no handles. It holds for every page, as
   * the tool does. The list is copied, and anything in it but a `CanvasDrawTool` is left out.
   *
   * @default ["rect", "ellipse", "polygon", "text"]
   */
  selectionAdjustingTools?: readonly CanvasDrawTool[];
  readOnly?: boolean;
  /**
   * The undo history: its options, or `false` for a host that keeps its own undo.
   * Read once, when the document is made; nothing changes it later.
   *
   * With `false` the document keeps no history at all, and nothing else changes
   * (marks, selection, gestures, commands and their events behave as with one):
   * - no gesture, commit, `transact`, `setPageShapes` (even with `history: true`)
   *   or command records an entry;
   * - the key binder (the document's input module, engine stage 5; not built yet)
   *   leaves Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y alone: not prevented, not
   *   stopped, nothing changed, so they reach the host's own listeners;
   * - every member that touches the history answers as an empty history does and
   *   never throws: `undo()`, `redo()` and the `"undo"`/`"redo"`/`{ undo }`/
   *   `{ redo }` commands return false; `canUndo()`/`canRedo()` false;
   *   `undoCount`/`redoCount` 0; `historyState()` says nothing to undo or redo;
   *   `clearHistory()` does nothing; `amendTransaction()` returns false and changes
   *   nothing (with no entry to amend, write derived marks with `transact`);
   *   `historyChange` and `historyApplied` never fire. A transaction still gets
   *   its id on `shapesChange` and `change`.
   *
   * Not the same as `{ maxEntries: 0 }`: that keeps one entry (the minimum) and
   * the keys.
   */
  history?: DocumentHistoryOptions | false;
  /** Development warnings (duplicate selectable ids, unknown selection ids). Default `console.warn`. */
  warn?: (message: string) => void;
  /** Clock in milliseconds (default `Date.now`); tests inject one. */
  now?: () => number;
}
