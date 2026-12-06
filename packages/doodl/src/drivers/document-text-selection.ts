/**
 * DocumentTextSelection - the one text-selection path of a document.
 *
 * With a text tool ("text-highlight" or "text-unhighlight") the browser's
 * native selection is the input. One driver per AnnotationDocument listens for
 * it once, across every page that has a text layer:
 *
 * - a press in any page's text layer starts the gesture; the drag may end
 *   anywhere (the next page, the gap between pages, page chrome);
 * - the press point stays the anchor of a drag, also when the browser moves
 *   the native anchor (Chrome does, for a drag that scrolls while its
 *   selection is still a caret): see `_anchoredRange`;
 * - when the selection is finished it is split by the text layers it crosses
 *   (`clipRangeToElement`): each page gets its own rects and its own text, and
 *   the gap, the page chrome and anything outside a text layer contribute
 *   nothing;
 * - a selection that lands on one page is handled exactly as the per-page
 *   `SelectionDriver` did (same filters, same text);
 * - a selection that lands on several pages is committed as ONE transaction
 *   (one undo, one redo) with one part per page. Highlights share a new
 *   `groupId`; an erase subtracts the rects from each page's highlights.
 *
 * Each page view registers itself as a `TextSelectionSurface`. The driver
 * enables the surfaces (canvas transparent to pointers, text layer selectable)
 * while the tool is a text tool and the document is editable.
 */

import type { AnnotationDocument } from "../document/annotation-document";
import type { PageId, PendingTextSelection } from "../document/types";
import { generateShapeGroupId } from "../shapes/text-highlight/factory";
import type { Bounds } from "../types";
import {
  captureSelectionPart,
  getSelectionPreviewRects,
  type SelectionPart,
  type SelectionPartContext,
} from "./selection-driver";
import {
  createDragBoundsTracker,
  createSpanRectsCache,
  isPositionedTextLayer,
  isSelectionWithinContainer,
  type DragBoundsTracker,
  type SpanRectsCache,
} from "./utils";

// =============================================================================
// TYPES
// =============================================================================

/** Selection options of one surface (the page view's, resolved). */
export interface TextSelectionSurfaceOptions {
  /** Minimum selection length to register (chars, default 1). */
  minSelectionLength?: number;
  /** Clear the native selection after capture (default true). */
  clearNativeSelection?: boolean;
  /** Merge overlapping and adjacent rects (default true). */
  mergeHighlights?: boolean;
  /** Validate rects against the text spans: "auto" (default), true, false. */
  validateAgainstSpans?: boolean | "auto";
}

/** One page, as the document-wide driver sees it. Page views implement this. */
export interface TextSelectionSurface {
  /** The page it shows (a pending selection's part names it; a later view of the page takes the part). */
  readonly pageId: PageId;
  readonly canvas: HTMLCanvasElement;
  /** The page's text layer, or null when it has none (it takes no part). */
  getTextLayer(): HTMLElement | null;
  /** Layer CSS pixels per page unit. */
  getScale(): number;
  getTextSelectionOptions(): TextSelectionSurfaceOptions;
  /** Show (or with null clear) the live preview of the selection on this page. */
  setTextSelectionPreview(rects: Bounds[] | null): void;
  /**
   * Apply this page's part of a finished selection with the document's tool
   * (`erase`: the tool it was made with). Returns the ids of the marks it added or changed.
   */
  applyTextSelection(
    rects: Bounds[],
    text: string,
    info?: { textStale?: boolean; groupId?: string; erase?: boolean }
  ): string[] | void;
}

/** One page's share of a selection. */
export interface TextSelectionPart {
  surface: TextSelectionSurface;
  part: SelectionPart;
}

interface ResolvedRange {
  surface: TextSelectionSurface;
  /** The selection (when `whole`) or its part inside the page's text layer. */
  range: Range;
  /** The selection lies entirely inside the page's text layer. */
  whole: boolean;
}

/** The range a gesture selects; `rebuilt` when it is not the browser's selection. */
interface AnchoredRange {
  range: Range;
  rebuilt: boolean;
}

interface SurfaceGesture {
  spanRects: SpanRectsCache;
  validateSpans: boolean;
}

/** A caret: a boundary point of the DOM. */
interface Caret {
  node: Node;
  offset: number;
}

interface Gesture {
  start: TextSelectionSurface;
  /**
   * Where the press placed the caret, the anchor of the drag (null: the
   * browser's anchor is kept, e.g. a double-click or a Shift+click).
   */
  press: Caret | null;
  /** Whether the press may still be taken from the first selection seen. */
  pressPending: boolean;
  dragTracker: DragBoundsTracker;
  /** Drag bounds in the frame of the start layer, so scrolling during the drag keeps them valid. */
  dragBounds: Pick<DragBoundsTracker, "isRectWithinBounds">;
  /** Viewport shift of the start layer since the press (0 until the view scrolls). */
  shift(): number;
  surfaces: Map<TextSelectionSurface, SurfaceGesture>;
  /** The number of the press that started it. */
  seq: number;
  /** The pending id this gesture continues (a third click, a Shift-press on it), else null. */
  continues: string | null;
}

/**
 * The pending selection (mode "host"): doodl's own record from the report until
 * its id ends. A commit applies these parts, never the browser's selection.
 */
interface PendingRecord {
  readonly id: string;
  readonly replaces?: string;
  readonly parts: readonly TextSelectionPart[];
  readonly text: string;
  /** The tool's action when it was made: a later tool change does not change it. */
  readonly erase: boolean;
  /** Clear the browser's selection when the id ends (the start page's `clearNativeSelection`). */
  readonly clearNative: boolean;
  /** The range it was made from (a copy): a Shift-press continues it while the browser's selection is still this. */
  range: Range;
  /** The press whose gesture made it (or reported it again): a multi-click's next press continues it. */
  press: number;
}

let pendingSeq = 0;

/** Whether the browser's selection is still exactly `range`. */
function isSelectionRange(range: Range): boolean {
  const selection = typeof window === "undefined" ? null : window.getSelection();
  if (!selection || selection.rangeCount === 0) return false;
  const current = selection.getRangeAt(0);
  try {
    return (
      current.compareBoundaryPoints(Range.START_TO_START, range) === 0 &&
      current.compareBoundaryPoints(Range.END_TO_END, range) === 0
    );
  } catch {
    return false; // another document or root
  }
}

/** The same pages, rects and texts (a continuing gesture that changed nothing). */
function sameParts(a: readonly TextSelectionPart[], b: readonly TextSelectionPart[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((pa, i) => {
    const pb = b[i]!;
    if (pa.surface.pageId !== pb.surface.pageId || pa.part.text !== pb.part.text) return false;
    if (pa.part.rects.length !== pb.part.rects.length) return false;
    return pa.part.rects.every((r, k) => {
      const s = pb.part.rects[k]!;
      return r.x === s.x && r.y === s.y && r.width === s.width && r.height === s.height;
    });
  });
}

// =============================================================================
// RANGE SPLITTING
// =============================================================================

/**
 * The part of `range` that lies inside `element`. `whole` is true when the
 * range lies entirely inside (then `range` is the range itself); otherwise it
 * is a new range cut at the element's edges. Null when nothing of the range is
 * inside (or only a collapsed point touches it). The range is never changed.
 */
export function clipRangeToElement(
  range: Range,
  element: Element
): { range: Range; whole: boolean } | null {
  const doc = element.ownerDocument;
  const full = doc.createRange();
  full.selectNodeContents(element);

  // range ends at or before the element's start, or starts at or after its end
  if (range.compareBoundaryPoints(Range.START_TO_END, full) <= 0) return null;
  if (range.compareBoundaryPoints(Range.END_TO_START, full) >= 0) return null;

  const startsBefore = range.compareBoundaryPoints(Range.START_TO_START, full) < 0;
  const endsAfter = range.compareBoundaryPoints(Range.END_TO_END, full) > 0;
  if (!startsBefore && !endsAfter) return { range, whole: true };

  const clipped = range.cloneRange();
  if (startsBefore) clipped.setStart(full.startContainer, full.startOffset);
  if (endsAfter) clipped.setEnd(full.endContainer, full.endOffset);
  return clipped.collapsed ? null : { range: clipped, whole: false };
}

/** The caret under a client point (null when the browser cannot tell). */
function caretFromPoint(doc: Document, x: number, y: number): Caret | null {
  const d = doc as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  try {
    if (typeof d.caretPositionFromPoint === "function") {
      const position = d.caretPositionFromPoint(x, y);
      if (position) return { node: position.offsetNode, offset: position.offset };
    }
    if (typeof d.caretRangeFromPoint === "function") {
      const range = d.caretRangeFromPoint(x, y);
      if (range) return { node: range.startContainer, offset: range.startOffset };
    }
  } catch {
    // no caret at that point
  }
  return null;
}

/** Whether the client point lies on the selection's (non-collapsed) range. */
function isPointInSelection(selection: Selection, x: number, y: number): boolean {
  if (selection.rangeCount === 0 || selection.isCollapsed) return false;
  const rects = selection.getRangeAt(0).getClientRects?.() ?? [];
  for (const rect of Array.from(rects)) {
    if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return true;
  }
  return false;
}

/**
 * The range from `anchor` to the selection's focus, in document order (the
 * focus may lie before the anchor: a backwards drag).
 */
function rangeFromCaret(anchor: Caret, selection: Selection): Range | null {
  const { focusNode, focusOffset } = selection;
  if (!focusNode) return null;
  const range = anchor.node.ownerDocument!.createRange();
  try {
    range.setStart(anchor.node, anchor.offset);
    range.setEnd(anchor.node, anchor.offset);
    if (range.comparePoint(focusNode, focusOffset) < 0) range.setStart(focusNode, focusOffset);
    else range.setEnd(focusNode, focusOffset);
  } catch {
    return null;
  }
  return range;
}

function inDocumentOrder(a: HTMLElement, b: HTMLElement): number {
  if (a === b) return 0;
  const position = a.compareDocumentPosition(b);
  if (position & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
  if (position & Node.DOCUMENT_POSITION_PRECEDING) return 1;
  return 0;
}

// =============================================================================
// DOCUMENT TEXT SELECTION
// =============================================================================

export class DocumentTextSelection {
  private readonly _doc: AnnotationDocument;
  private readonly _surfaces = new Set<TextSelectionSurface>();
  /** Surfaces that are enabled, with the text layer they were enabled on. */
  private readonly _enabled = new Map<TextSelectionSurface, HTMLElement>();
  private _unsubscribe: (() => void)[] = [];
  private _listening = false;

  private _gesture: Gesture | null = null;
  private _isSelecting = false;
  private _hasPendingFinalization = false; // guard against double RAF finalization
  private _previewed = new Set<TextSelectionSurface>();
  /** Mode "host": the one pending selection (null when none). */
  private _pending: PendingRecord | null = null;
  /** Presses on a page's text, counted (a multi-click continues the selection the previous press made). */
  private _pressSeq = 0;

  private readonly _onMouseDown = (e: MouseEvent): void => this._handleMouseDown(e);
  private readonly _onMouseUp = (e: MouseEvent): void => this._handleMouseUp(e);
  private readonly _onMouseMove = (e: MouseEvent): void => this._handleMouseMove(e);
  private readonly _onSelectionChange = (): void => this._handleSelectionChange();

  constructor(doc: AnnotationDocument) {
    this._doc = doc;
  }

  // ===========================================================================
  // SURFACES
  // ===========================================================================

  /** Add a page. It takes part once it has a text layer and the tool is a text tool. */
  register(surface: TextSelectionSurface): void {
    if (this._surfaces.has(surface)) return;
    this._surfaces.add(surface);
    if (this._surfaces.size === 1) {
      this._unsubscribe.push(
        this._doc.on("toolChange", () => this.sync()),
        this._doc.on("readOnlyChange", () => this.sync())
      );
    }
    this.sync();
    // a view of a page that holds a part of the pending selection draws it
    const rects = this._pendingRectsOn(surface);
    if (rects) surface.setTextSelectionPreview(rects);
  }

  /** Remove a page (it was destroyed, or lost its text layer). */
  unregister(surface: TextSelectionSurface): void {
    if (!this._surfaces.delete(surface)) return;
    this._disableSurface(surface);
    this._previewed.delete(surface);
    if (this._gesture?.start === surface) this._abortGesture();
    if (this._surfaces.size === 0) {
      for (const off of this._unsubscribe) off();
      this._unsubscribe = [];
    }
    this._syncListeners();
  }

  /** Whether any page takes part right now (a text tool, an editable document). */
  isEnabled(): boolean {
    return this._enabled.size > 0;
  }

  /** Re-evaluate which pages take part (the tool, read-only or a text layer changed). */
  sync(): void {
    const on = isTextTool(this._doc.tool) && !this._doc.readOnly;
    for (const surface of this._surfaces) {
      const layer = surface.getTextLayer();
      const current = this._enabled.get(surface);
      if (on && layer) {
        if (current !== layer) {
          this._disableSurface(surface);
          this._enableSurface(surface, layer);
        }
      } else if (current) {
        this._disableSurface(surface);
      }
    }
    this._syncListeners();
  }

  private _enableSurface(surface: TextSelectionSurface, layer: HTMLElement): void {
    this._enabled.set(surface, layer);
    // Make canvas transparent to pointer events
    surface.canvas.style.pointerEvents = "none";
    // Enable text selection on the text layer. CSS only stops a selection from
    // starting, never from extending, so the real containment is the
    // post-processing (clip to the layer, drag bounds, span validation).
    layer.style.userSelect = "text";
    layer.style.cursor = "text";
  }

  private _disableSurface(surface: TextSelectionSurface): void {
    const layer = this._enabled.get(surface);
    if (!layer) return;
    this._enabled.delete(surface);
    surface.canvas.style.pointerEvents = "auto";
    layer.style.userSelect = "";
    layer.style.cursor = "default";
  }

  private _syncListeners(): void {
    const want = this._enabled.size > 0;
    if (want === this._listening) {
      if (!want) this._abortGesture();
      return;
    }
    this._listening = want;
    if (want) {
      document.addEventListener("mousedown", this._onMouseDown, { capture: true });
      document.addEventListener("mouseup", this._onMouseUp, { capture: true });
      document.addEventListener("mousemove", this._onMouseMove, { passive: true });
      document.addEventListener("selectionchange", this._onSelectionChange);
    } else {
      document.removeEventListener("mousedown", this._onMouseDown, { capture: true });
      document.removeEventListener("mouseup", this._onMouseUp, { capture: true });
      document.removeEventListener("mousemove", this._onMouseMove);
      document.removeEventListener("selectionchange", this._onSelectionChange);
      this._abortGesture();
    }
  }

  /**
   * Drop the gesture and every preview (no selection is applied). A gesture
   * that continued the pending selection ends with it reported again.
   */
  private _abortGesture(): void {
    const g = this._gesture;
    this._isSelecting = false;
    this._hasPendingFinalization = false;
    this._gesture = null;
    this._clearPreviews();
    if (g) this._endContinuing(g);
  }

  /**
   * Stop listening and release every page. The pending selection goes with the
   * driver (the document's end): it ends, makes nothing and reports nothing.
   * Nothing else drops it while the document lives.
   */
  destroy(): void {
    for (const surface of [...this._surfaces]) this.unregister(surface);
    this._pending = null;
  }

  // ===========================================================================
  // EVENT HANDLERS
  // ===========================================================================

  private _handleMouseDown(e: MouseEvent): void {
    const target = e.target;
    if (!(target instanceof Node)) return;
    let start: TextSelectionSurface | null = null;
    for (const [surface, layer] of this._enabled) {
      if (layer.contains(target)) {
        start = surface;
        break;
      }
    }
    if (!start) return;

    // A gesture not finished yet (a fast multi-click's press before the last
    // one's frame) is replaced by this one.
    const prev = this._gesture;
    const seq = ++this._pressSeq;

    // A press on a page's text while a selection is pending is the host's to
    // hear, once, here in the press's own dispatch, before this press makes
    // anything (and before the browser acts on it, so a commit in the call
    // that clears the browser's selection lets the press start a new one).
    const pending = this._pending;
    let reportError: { error: unknown } | null = null;
    let continues = false;
    if (pending) {
      continues = this._continues(e, pending, prev, seq);
      // a continuing gesture cut short by this press ends now, unless this press continues it
      if (prev && !continues) this._endContinuing(prev);
      try {
        this._doc.reportTextSelection("textSelectionPress", { pending: pending.id, continues });
      } catch (error) {
        reportError = { error }; // the gesture still starts; the listener's error is rethrown below
      }
      // the host turned text selection off in the call (a tool change): no gesture
      if (!this._enabled.has(start)) {
        if (reportError) throw reportError.error;
        return;
      }
    }

    this._isSelecting = true;
    // Cancel any pending finalization from the previous gesture: a
    // double-click's second mousedown arrives before the first one's RAF.
    this._hasPendingFinalization = false;

    const startLayer = this._enabled.get(start)!;

    // The press point anchors the drag. Only a plain press places a caret
    // there: a double/triple-click selects a word or line, a Shift+click
    // extends the current selection, and a press on a selection may drag it.
    const selection = startLayer.ownerDocument.getSelection();
    const plainPress =
      e.button === 0 &&
      e.detail <= 1 &&
      !e.shiftKey &&
      !(selection && isPointInSelection(selection, e.clientX, e.clientY));
    let press: Caret | null = null;
    if (plainPress) {
      const caret = caretFromPoint(startLayer.ownerDocument, e.clientX, e.clientY);
      if (caret && startLayer.contains(caret.node)) press = caret;
    }

    const top0 = startLayer.getBoundingClientRect().top;
    let lastShift = 0;
    const shift = (): number => {
      if (!startLayer.isConnected) return lastShift;
      const rect = startLayer.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return lastShift;
      lastShift = top0 - rect.top;
      return lastShift;
    };

    const dragTracker = createDragBoundsTracker();
    dragTracker.start(e.clientY);
    const surfaces = new Map<TextSelectionSurface, SurfaceGesture>();
    for (const [surface, layer] of this._enabled) {
      const setting = surface.getTextSelectionOptions().validateAgainstSpans ?? "auto";
      surfaces.set(surface, {
        spanRects: createSpanRectsCache(layer),
        validateSpans: setting === "auto" ? isPositionedTextLayer(layer) : setting,
      });
    }
    this._gesture = {
      start,
      press,
      pressPending: plainPress,
      dragTracker,
      dragBounds: {
        isRectWithinBounds: (rect, tolerance) => {
          const s = shift();
          return dragTracker.isRectWithinBounds(
            s === 0
              ? rect
              : ({ top: rect.top + s, bottom: rect.bottom + s } as DOMRect),
            tolerance
          );
        },
      },
      shift,
      surfaces,
      seq,
      // the host may have ended the pending id in the call: then there is nothing to continue
      continues: continues && pending && this._pending === pending ? pending.id : null,
    };
    if (reportError) throw reportError.error;
  }

  /**
   * Whether a press continues the pending selection: a click count above 1
   * that follows the press that made it (or a continuing press of the same
   * multi-click), or Shift held while the browser's selection is still it.
   */
  private _continues(e: MouseEvent, pending: PendingRecord, prev: Gesture | null, seq: number): boolean {
    if (e.button !== 0) return false;
    if (e.detail > 1) {
      if (pending.press === seq - 1) return true;
      if (prev && prev.seq === seq - 1 && prev.continues === pending.id) return true;
    }
    return e.shiftKey && isSelectionRange(pending.range);
  }

  /**
   * A gesture that continued the pending selection ends: it always ends with
   * one report, here the same id again (nothing came of it).
   */
  private _endContinuing(g: Gesture): void {
    const pending = this._pending;
    if (!pending || g.continues !== pending.id) return;
    g.continues = null;
    pending.press = g.seq;
    this._redrawPending(pending);
    this._doc.reportTextSelection("textSelectionEnd", this._publicOf(pending, false));
  }

  private _handleMouseMove(e: MouseEvent): void {
    const g = this._gesture;
    if (!this._isSelecting || !g) return;
    g.dragTracker.update(e.clientY + g.shift());
  }

  private _handleMouseUp(e: MouseEvent): void {
    const g = this._gesture;
    if (!this._isSelecting || !g) return;
    this._isSelecting = false;
    g.dragTracker.update(e.clientY + g.shift());

    // Mark pending finalization (guards against double RAF on double-click)
    this._hasPendingFinalization = true;

    // requestAnimationFrame lets the browser's double-click word selection
    // complete: the Selection may not reflect the full word right after mouseup.
    requestAnimationFrame(() => this._finalize());
  }

  private _handleSelectionChange(): void {
    const g = this._gesture;
    if (!this._isSelecting || !g) return;

    const selection = window.getSelection();
    if (!selection) return;
    const anchored = this._anchoredRange(selection, g, true);
    if (!anchored) return;

    const resolved = this._resolveRanges(anchored, selection, g);
    if (resolved.length === 0) return;

    const shown = new Set<TextSelectionSurface>();
    for (const { surface, range } of resolved) {
      const rects = getSelectionPreviewRects(range, this._partContext(surface, g));
      if (rects.length === 0) continue;
      surface.setTextSelectionPreview(rects);
      shown.add(surface);
      this._previewed.add(surface);
    }
    // a page the selection no longer reaches shows no preview (or the pending selection's)
    for (const surface of [...this._previewed]) {
      if (!shown.has(surface)) {
        surface.setTextSelectionPreview(this._pendingRectsOn(surface));
        this._previewed.delete(surface);
      }
    }
  }

  /**
   * Finish the selection (after the RAF that lets double-click word
   * selection complete): split it by page and commit it, or in mode "host"
   * hold it as the pending selection and hand it to the host.
   */
  private _finalize(): void {
    // Guard against double finalization (fast double-click, where both RAFs run
    // after the word selection is set)
    if (!this._hasPendingFinalization) return;
    this._hasPendingFinalization = false;
    const g = this._gesture;
    if (!g) return;

    const selection = window.getSelection();
    const anchored = selection ? this._anchoredRange(selection, g, false) : null;
    if (!selection || !anchored) {
      this._end(g, true);
      return;
    }

    const resolved = this._resolveRanges(anchored, selection, g);
    if (resolved.length === 0) {
      this._end(g, true);
      return;
    }

    const startOptions = g.start.getTextSelectionOptions();
    const text = anchored.rebuilt ? anchored.range.toString() : selection.toString();
    if (text.length < (startOptions.minSelectionLength ?? 1)) {
      this._end(g, true);
      return;
    }

    const parts = this._captureParts(text, resolved, g);
    if (parts.length === 0) {
      this._end(g, true);
      return;
    }
    this._end(g, false);
    if (this._doc.textSelectionMode === "host") {
      this._hold(parts, g, anchored.range, startOptions.clearNativeSelection ?? true);
      return;
    }
    this.commitParts(parts);
    this._endContinuing(g);

    if (startOptions.clearNativeSelection ?? true) {
      requestAnimationFrame(() => {
        selection.removeAllRanges();
      });
    }
  }

  /** The gesture is over; `nothing`: it selected nothing (a continuing one reports the pending id again). */
  private _end(g: Gesture, nothing: boolean): void {
    g.dragTracker.reset();
    if (this._gesture === g) this._gesture = null;
    this._clearPreviews();
    if (nothing) this._endContinuing(g);
  }

  private _clearPreviews(): void {
    for (const surface of this._previewed) {
      surface.setTextSelectionPreview(this._pendingRectsOn(surface));
    }
    this._previewed.clear();
  }

  // ===========================================================================
  // THE PENDING SELECTION (mode "host")
  // ===========================================================================

  /**
   * Hold a finished selection as the pending one and hand it to the host. A
   * gesture that continued the pending selection replaces it (`replaces`), or
   * reports the same id again when it changed nothing; any other pending id
   * the host left open ends here, making nothing.
   */
  private _hold(
    parts: TextSelectionPart[],
    g: Gesture,
    range: Range,
    clearNative: boolean
  ): void {
    const old = this._pending;
    const erase = this._doc.tool === "text-unhighlight";
    const continued = old !== null && g.continues === old.id;
    if (continued && sameParts(old.parts, parts) && old.erase === erase) {
      old.range = range.cloneRange();
      this._endContinuing(g);
      return;
    }
    const record: PendingRecord = {
      id: `text-selection-${++pendingSeq}`,
      ...(continued ? { replaces: old.id } : {}),
      parts,
      text: parts.map((p) => p.part.text).join("\n"),
      erase,
      clearNative,
      range: range.cloneRange(),
      press: g.seq,
    };
    this._pending = record;
    if (old) this._redrawPending(old);
    this._redrawPending(record);
    this._doc.reportTextSelection("textSelectionEnd", this._publicOf(record, true));
  }

  /** The pending selection as the host sees it (a copy), or null. */
  getPending(): PendingTextSelection | null {
    return this._pending ? this._publicOf(this._pending, true) : null;
  }

  /**
   * Apply the pending selection `id` from the record with commit mode's own
   * function (`commitParts`), and end it. The ids of the marks made; empty when
   * `id` is not pending.
   */
  commitPending(id: string): string[] {
    const record = this._take(id);
    if (!record) return [];
    const parts = record.parts.map((p) => ({ surface: this._surfaceOf(p.surface), part: p.part }));
    return this.commitParts(parts, { erase: record.erase });
  }

  /** End the pending selection `id`, making nothing. False when `id` is not pending. */
  cancelPending(id: string): boolean {
    return this._take(id) !== null;
  }

  /** End the pending id: its preview goes, and the browser's selection when it is still the record's. */
  private _take(id: string): PendingRecord | null {
    const record = this._pending;
    if (!record || record.id !== id) return null;
    this._pending = null;
    this._redrawPending(record);
    if (record.clearNative && isSelectionRange(record.range)) {
      window.getSelection()?.removeAllRanges();
    }
    return record;
  }

  private _publicOf(record: PendingRecord, withReplaces: boolean): PendingTextSelection {
    return {
      id: record.id,
      ...(withReplaces && record.replaces !== undefined ? { replaces: record.replaces } : {}),
      parts: record.parts.map(({ surface, part }) => ({
        pageId: surface.pageId,
        rects: part.rects.map((r) => ({ ...r })),
        text: part.text,
      })),
      text: record.text,
    };
  }

  /** The page view that applies a part now: the one it was made on, else a later view of the same page. */
  private _surfaceOf(surface: TextSelectionSurface): TextSelectionSurface {
    if (this._surfaces.has(surface)) return surface;
    for (const s of this._surfaces) if (s.pageId === surface.pageId) return s;
    return surface;
  }

  /** The pending selection's rects on a page, or null. */
  private _pendingRectsOn(surface: TextSelectionSurface): Bounds[] | null {
    const record = this._pending;
    if (!record) return null;
    for (const { surface: s, part } of record.parts) {
      if (s === surface || s.pageId === surface.pageId) return part.rects.map((r) => ({ ...r }));
    }
    return null;
  }

  /** Redraw the pages a record has parts on (the gesture's own preview wins while it runs). */
  private _redrawPending(record: PendingRecord): void {
    for (const surface of this._surfaces) {
      if (this._previewed.has(surface)) continue;
      const on = record.parts.some(
        ({ surface: s }) => s === surface || s.pageId === surface.pageId
      );
      if (on) surface.setTextSelectionPreview(this._pendingRectsOn(surface));
    }
  }

  // ===========================================================================
  // SPLITTING AND COMMIT
  // ===========================================================================

  private _partContext(surface: TextSelectionSurface, g: Gesture): SelectionPartContext {
    const layer = this._enabled.get(surface)!;
    const state = g.surfaces.get(surface)!;
    const options = surface.getTextSelectionOptions();
    return {
      textLayer: layer,
      scale: surface.getScale(),
      spanRects: state.spanRects,
      dragBounds: g.dragBounds,
      validateSpans: state.validateSpans,
      merge: options.mergeHighlights ?? true,
    };
  }

  /**
   * The pages a selection reaches, in document order, with the range each one
   * works on: the selection itself when it lies inside the page's text layer
   * (`whole`, exactly the per-page behaviour), else the part cut at the layer's
   * edges. Whatever lies outside every text layer (the gap between pages, page
   * chrome, side panels) belongs to no page.
   */
  private _resolveRanges(
    anchored: AnchoredRange,
    selection: Selection,
    g: Gesture
  ): ResolvedRange[] {
    const { range, rebuilt } = anchored;
    const candidates: [TextSelectionSurface, HTMLElement][] = [];
    for (const [surface, layer] of this._enabled) {
      if (!g.surfaces.has(surface)) continue;
      // a rebuilt range is not the selection: clipping alone says which pages it reaches
      if (rebuilt || isSelectionWithinContainer(selection, layer)) {
        candidates.push([surface, layer]);
      }
    }
    candidates.sort((a, b) => inDocumentOrder(a[1], b[1]));
    const resolved: ResolvedRange[] = [];
    for (const [surface, layer] of candidates) {
      const clip = clipRangeToElement(range, layer);
      if (clip) resolved.push({ surface, ...clip });
    }
    return resolved;
  }

  /**
   * The range the gesture selects: from the press point to the selection's
   * focus. Null when it selects nothing (a caret).
   *
   * Chrome re-anchors a drag whose selection is still a caret (a press with
   * no move yet, or moves only over non-selectable space such as PDF.js's
   * `endOfContent`): once the view scrolls, its next drag moves restart the
   * selection at the pointer, so the press point is lost. When the
   * selection's anchor is no longer the press caret, the range is rebuilt
   * from the press caret to the current focus and, while the drag runs
   * (`repair`), the native selection is set to it too, so the browser goes on
   * extending from the press point. Where the anchor is the press caret (a
   * drag inside one page, word/line selection, keyboard selection) the
   * browser's selection is used as it is.
   */
  private _anchoredRange(selection: Selection, g: Gesture, repair: boolean): AnchoredRange | null {
    if (selection.rangeCount === 0) return null;
    const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
    // The browser's own caret at the press is the truth: the first selection
    // seen in the gesture still has it (a re-anchor needs a scroll first).
    if (g.pressPending) {
      g.pressPending = false;
      const layer = this._enabled.get(g.start);
      if (anchorNode && layer?.contains(anchorNode)) {
        g.press = { node: anchorNode, offset: anchorOffset };
      }
    }
    // a text layer that re-rendered dropped the press node: keep the browser's anchor
    if (g.press && !g.press.node.isConnected) g.press = null;
    const press = g.press;
    if (!press || (anchorNode === press.node && anchorOffset === press.offset)) {
      return selection.isCollapsed ? null : { range: selection.getRangeAt(0), rebuilt: false };
    }

    const range = rangeFromCaret(press, selection);
    if (repair && focusNode) {
      try {
        selection.setBaseAndExtent(press.node, press.offset, focusNode, focusOffset);
      } catch {
        // the rebuilt range still drives the preview and the commit
      }
    }
    return range && !range.collapsed ? { range, rebuilt: true } : null;
  }

  /**
   * One part per page that keeps a rect after the filters. A selection inside
   * one text layer keeps the browser's selection string as today; a cut part
   * takes the text under its rects (its own range string when that cannot be
   * derived), so a page never carries another page's words.
   */
  private _captureParts(
    text: string,
    resolved: readonly ResolvedRange[],
    g: Gesture
  ): TextSelectionPart[] {
    const parts: TextSelectionPart[] = [];
    for (const { surface, range, whole } of resolved) {
      const ctx = this._partContext(surface, g);
      const part = whole
        ? captureSelectionPart(range, text, ctx)
        : captureSelectionPart(range, range.toString(), ctx, { preferDerived: true });
      if (part) parts.push({ surface, part });
    }
    return parts;
  }

  /**
   * Apply the parts of a finished selection with the document's tool. One part
   * is applied as it always was; several are one transaction (one undo and one
   * redo), and highlights share a new `groupId`. Commit mode calls it when a
   * selection finishes; mode "host" calls the same function later, from the
   * pending record (`erase`: the tool's action when the selection was made).
   * Returns the ids of the marks it added or changed.
   */
  commitParts(parts: readonly TextSelectionPart[], options: { erase?: boolean } = {}): string[] {
    const doc = this._doc;
    if (doc.readOnly || parts.length === 0) return [];
    const erase = options.erase ?? doc.tool === "text-unhighlight";
    if (parts.length === 1) {
      const { surface, part } = parts[0]!;
      return surface.applyTextSelection(part.rects, part.text, { textStale: part.textStale, erase }) ?? [];
    }
    const groupId = erase ? undefined : generateShapeGroupId();
    const made: string[] = [];
    doc.transact(
      erase ? "Erase" : "Highlight",
      () => {
        for (const { surface, part } of parts) {
          const ids = surface.applyTextSelection(part.rects, part.text, {
            textStale: part.textStale,
            groupId,
            erase,
          });
          if (ids) made.push(...ids);
        }
      },
      { origin: "user" }
    );
    return made;
  }
}

// =============================================================================
// REGISTRY
// =============================================================================

function isTextTool(tool: string): boolean {
  return tool === "text-highlight" || tool === "text-unhighlight";
}

const DRIVERS = new WeakMap<AnnotationDocument, DocumentTextSelection>();

/** The document's text-selection driver (created on first use). */
export function getDocumentTextSelection(doc: AnnotationDocument): DocumentTextSelection {
  let driver = DRIVERS.get(doc);
  if (!driver) {
    driver = new DocumentTextSelection(doc);
    DRIVERS.set(doc, driver);
  }
  return driver;
}
