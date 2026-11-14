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
  readonly canvas: HTMLCanvasElement;
  /** The page's text layer, or null when it has none (it takes no part). */
  getTextLayer(): HTMLElement | null;
  /** Layer CSS pixels per page unit. */
  getScale(): number;
  getTextSelectionOptions(): TextSelectionSurfaceOptions;
  /** Show (or with null clear) the live preview of the selection on this page. */
  setTextSelectionPreview(rects: Bounds[] | null): void;
  /** Apply this page's part of a finished selection with the document's tool. */
  applyTextSelection(
    rects: Bounds[],
    text: string,
    info?: { textStale?: boolean; groupId?: string }
  ): void;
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

  /** Drop the gesture and every preview (no selection is applied). */
  private _abortGesture(): void {
    this._isSelecting = false;
    this._hasPendingFinalization = false;
    this._gesture = null;
    this._clearPreviews();
  }

  /** Stop listening and release every page. */
  destroy(): void {
    for (const surface of [...this._surfaces]) this.unregister(surface);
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
    };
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
    // a page the selection no longer reaches shows no preview
    for (const surface of [...this._previewed]) {
      if (!shown.has(surface)) {
        surface.setTextSelectionPreview(null);
        this._previewed.delete(surface);
      }
    }
  }

  /**
   * Finish the selection (after the RAF that lets double-click word
   * selection complete): split it by page and commit.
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
      this._end();
      return;
    }

    const resolved = this._resolveRanges(anchored, selection, g);
    if (resolved.length === 0) {
      this._end();
      return;
    }

    const startOptions = g.start.getTextSelectionOptions();
    const text = anchored.rebuilt ? anchored.range.toString() : selection.toString();
    if (text.length < (startOptions.minSelectionLength ?? 1)) {
      this._end();
      return;
    }

    const parts = this._captureParts(text, resolved, g);
    this._end();
    if (parts.length === 0) return;
    this.commitParts(parts);

    if (startOptions.clearNativeSelection ?? true) {
      requestAnimationFrame(() => {
        selection.removeAllRanges();
      });
    }
  }

  private _end(): void {
    this._gesture?.dragTracker.reset();
    this._gesture = null;
    this._clearPreviews();
  }

  private _clearPreviews(): void {
    for (const surface of this._previewed) surface.setTextSelectionPreview(null);
    this._previewed.clear();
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
   * redo), and highlights share a new `groupId`.
   */
  commitParts(parts: readonly TextSelectionPart[]): void {
    const doc = this._doc;
    if (doc.readOnly || parts.length === 0) return;
    if (parts.length === 1) {
      const { surface, part } = parts[0]!;
      surface.applyTextSelection(part.rects, part.text, { textStale: part.textStale });
      return;
    }
    const erase = doc.tool === "text-unhighlight";
    const groupId = erase ? undefined : generateShapeGroupId();
    doc.transact(
      erase ? "Erase" : "Highlight",
      () => {
        for (const { surface, part } of parts) {
          surface.applyTextSelection(part.rects, part.text, {
            textStale: part.textStale,
            groupId,
          });
        }
      },
      { origin: "user" }
    );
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
