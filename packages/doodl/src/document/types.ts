/**
 * Document model types
 *
 * The AnnotationDocument owns every mark of a multi-page document (each tagged
 * with its page), the one selection, tool and style, the active page, the one
 * gesture in progress, one undo history, and the events. It has no DOM.
 */

import type { PingOrder, PingTiming } from "../effects/ping-plan";
import type { DrawShape } from "../shapes/common/types/shape";
import type { DrawTool } from "../tools";
import type { Bounds, Point } from "../types/geometry";
import type { ShapeStyle } from "../types/style";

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
  pointerId?: number | null;
  /** Several clicks make one gesture (polygon). Defaults to `kind === "polygon"`. */
  multiClick?: boolean;
}

export interface GestureInfo {
  id: number;
  pageId: PageId;
  pointerId: number | null;
  kind: string;
  multiClick: boolean;
}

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

export interface DocumentPingOptions {
  type?: string;
  duration?: number;
  color?: [number, number, number];
  /** Second colour for tints and glows (see `PingOptions.fill`). */
  fill?: [number, number, number];
  /** Hold an outline instead of motion (see `PingOptions.reducedMotion`). */
  reducedMotion?: boolean;
  /**
   * How several marks play (see `PingOptions.timing`). Applies within each
   * page: a view plays the marks of its own page.
   */
  timing?: PingTiming;
  /** Gap in ms for `timing: "sequence"` (see `PingOptions.stagger`). */
  stagger?: number;
  /** Order of several marks on a page (see `PingOptions.order`). */
  order?: PingOrder;
}

// =============================================================================
// TEXT SELECTION HANDED TO THE HOST
// =============================================================================

/**
 * What a finished text selection does, set once per document (the document has
 * one text-selection driver, and a selection may cross pages):
 * - `"commit"` (default): the selection is applied at once with the tool, as
 *   it always was. No text-selection event fires.
 * - `"host"`: the selection is held as a pending selection and handed to the
 *   host (`textSelectionEnd`); a mark is made only by
 *   `commitTextSelection(id)`. doodl never makes one by itself.
 */
export type TextSelectionMode = "commit" | "host";

/** One page's share of a pending text selection. */
export interface PendingTextSelectionPart {
  pageId: PageId;
  /** Page units at scale 1, origin the top-left of the page's text layer, one rect per row. */
  rects: Bounds[];
  /** Exactly the text the page's mark of this part would store. */
  text: string;
}

/**
 * A finished text selection doodl holds and has not applied. It is doodl's own
 * record from the report until its id ends (committed, cancelled or replaced):
 * a commit applies these parts and this text, whatever happened to the
 * browser's selection since.
 */
export interface PendingTextSelection {
  /** New per reported selection; the same id is reported again when a continuing gesture changed nothing. */
  id: string;
  /** The pending id this one took the place of (a continuing gesture that changed the selection). */
  replaces?: string;
  /** One entry per page, in document order. */
  parts: PendingTextSelectionPart[];
  /** One part: its text. Several: their texts in page order, joined by a line break. */
  text: string;
}

/** A press on a page's text while a selection is pending. */
export interface TextSelectionPress {
  /** The pending id when the press came. */
  pending: string;
  /**
   * True for a press the browser treats as changing the pending selection: a
   * click count above 1 that follows the press that made it (a third click),
   * or Shift held while the browser's selection is still the pending one.
   * Such a gesture always ends with one `textSelectionEnd`: a new id with
   * `replaces`, or the same id again when nothing came of it.
   */
  continues: boolean;
}

export interface DocumentEvents {
  /** Once per commit per page. Never during a gesture. */
  shapesChange: (
    pageId: PageId,
    shapes: readonly DocShape[],
    meta: ShapesChangeMeta
  ) => void;
  /** Once per transaction, after the per-page `shapesChange` events. */
  change: (event: DocumentChangeEvent) => void;
  selectionChange: (event: DocumentSelectionChangeEvent) => void;
  historyChange: (state: DocumentHistoryState) => void;
  historyApplied: (event: HistoryAppliedEvent) => void;
  toolChange: (tool: DrawTool) => void;
  styleChange: (style: ShapeStyle) => void;
  readOnlyChange: (readOnly: boolean) => void;
  activePageChange: (pageId: PageId | null) => void;
  gestureChange: (gesture: GestureInfo | null) => void;
  /** Optional live working copy of a gesture, without history. */
  gesturePreview: (event: GesturePreviewEvent) => void;
  locate: (event: LocateEvent) => void;
  /**
   * Text selection mode `"host"`: a text selection finished and is now the
   * pending one (any earlier pending id the host left open ended, making nothing).
   */
  textSelectionEnd: (selection: PendingTextSelection) => void;
  /**
   * A press on a page's text while a selection is pending, once per press,
   * inside the press's own dispatch (mousedown, capture phase), before anything
   * that press makes. Not continuing: end the pending id in this call.
   */
  textSelectionPress: (press: TextSelectionPress) => void;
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
  readOnly?: boolean;
  history?: DocumentHistoryOptions;
  /** Development warnings (duplicate selectable ids, unknown selection ids). Default `console.warn`. */
  warn?: (message: string) => void;
  /** Clock in milliseconds (default `Date.now`); tests inject one. */
  now?: () => number;
  /** What a finished text selection does (default `"commit"`); see `TextSelectionMode`. */
  textSelection?: TextSelectionMode;
}
