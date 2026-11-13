/**
 * SelectionDriver - Handles DOM text selection for text highlight tool
 *
 * Captures text selection from underlying DOM content and converts
 * selection rectangles to canvas coordinates for highlight rendering.
 *
 * Features:
 * - Tracks DOM text selection events
 * - Converts DOMRect to canvas-relative Bounds
 * - Handles multi-line selections (multiple rects)
 * - PDF.js text layers: validates rects against the positioned text spans
 *   (filters phantom rects)
 * - Plain HTML text: takes the selected text nodes' line rects, clipped to
 *   the container
 * - Clears native selection after capture
 *
 * Page views no longer use this class: a document's text selection runs in
 * one `DocumentTextSelection` that splits a selection across pages. The class
 * stays for hosts with a single container; both share `captureSelectionPart`.
 */

import { mergeHighlightRects } from "../shapes/text-highlight/merge";
import { deriveTextFromRects } from "../shapes/text-highlight/text-derive";
import type { Bounds, DrawModifiers, Point } from "../types";
import {
  createDragBoundsTracker,
  createSpanRectsCache,
  getRangeTextRects,
  isLegitimateTextRect,
  isPositionedTextLayer,
  isSelectionWithinContainer,
  isVerticallyBetween,
  rectsOverlap,
  type DragBoundsTracker,
  type SpanRectsCache,
} from "./utils";

// =============================================================================
// TYPES
// =============================================================================

/** Extra facts about a finalized selection */
export interface SelectionEndInfo {
  /** True when `text` is the browser's selection string, not derived from the rects */
  textStale: boolean;
}

export interface SelectionDriverCallbacks {
  /** Called when selection starts */
  onSelectionStart?: (point: Point) => void;
  /** Called as selection changes (for preview) */
  onSelectionChange?: (rects: Bounds[], text: string) => void;
  /**
   * Called when selection is finalized.
   *
   * `text` is the browser's selection string (whitespace collapsed) when no
   * rect was filtered out. When filtering (drag bounds, span validation,
   * container clip) removed rects, it is the text under the rects that
   * survived; if that cannot be derived (no layout), `text` falls back to the
   * selection string and `info.textStale` is true.
   */
  onSelectionEnd: (
    rects: Bounds[],
    text: string,
    info?: SelectionEndInfo
  ) => void;
  /** Called if selection cancelled */
  onSelectionCancel?: () => void;
}

export interface SelectionDriverOptions {
  /** Scale factor for coordinate conversion */
  scale?: number;
  /** Minimum selection length to register (chars) */
  minSelectionLength?: number;
  /** Clear native selection after capture */
  clearNativeSelection?: boolean;
  /** Merge overlapping/adjacent highlight rects (default: true) */
  mergeHighlights?: boolean;
  /**
   * Validate selection rects against the container's text spans to drop
   * phantom rects (default: "auto").
   *
   * - "auto": validate only when the container is a PDF.js text layer
   *   (`.textLayer` / `.react-pdf__Page__textContent`, or absolutely
   *   positioned text spans)
   * - true: always validate (previous behaviour for every container)
   * - false: never validate; use the selected text nodes' rects, as for
   *   ordinary HTML text
   */
  validateAgainstSpans?: boolean | "auto";
}

/** A rect in viewport (client) coordinates */
type ViewportRect = Pick<DOMRect, "left" | "top" | "width" | "height">;

// =============================================================================
// SELECTION PARTS (shared with the document-wide driver)
// =============================================================================

/** What `getSelectionPartRects` and `captureSelectionPart` need to know about one text layer. */
export interface SelectionPartContext {
  /** The text layer the rects are taken from and clipped to. */
  textLayer: HTMLElement;
  /** Layer CSS pixels per page unit. */
  scale: number;
  /** Span rects of the layer for this gesture (PDF.js layers). */
  spanRects: SpanRectsCache;
  /** Where the drag went (viewport coordinates). */
  dragBounds: Pick<DragBoundsTracker, "isRectWithinBounds">;
  /** Validate rects against the positioned text spans (resolved, not "auto"). */
  validateSpans: boolean;
  /** Merge overlapping and adjacent rects. */
  merge: boolean;
}

/** The part of a selection that lies in one text layer. */
export interface SelectionPart {
  /** Rects in page units. */
  rects: Bounds[];
  text: string;
  /** True when `text` could not be derived from the rects and may be too wide. */
  textStale: boolean;
}

/**
 * Filtered selection rects of one text layer in logical (unscaled) layer
 * coordinates, and how many sizable rects the filters removed.
 */
export function getSelectionPartRects(
  range: Range,
  ctx: SelectionPartContext
): { rects: Bounds[]; dropped: number } {
  const refRect = ctx.textLayer.getBoundingClientRect();
  const counter = { dropped: 0 };
  const rects = ctx.validateSpans
    ? getSpanValidatedRects(range, refRect, ctx, counter)
    : getTextRects(range, refRect, counter);

  return {
    dropped: counter.dropped,
    rects: rects.map((rect) => ({
      x: (rect.left - refRect.left) / ctx.scale,
      y: (rect.top - refRect.top) / ctx.scale,
      width: rect.width / ctx.scale,
      height: rect.height / ctx.scale,
    })),
  };
}

/** Rects for the live preview: filtered, and merged when the context merges. */
export function getSelectionPreviewRects(
  range: Range,
  ctx: SelectionPartContext
): Bounds[] {
  const { rects } = getSelectionPartRects(range, ctx);
  return ctx.merge ? mergeHighlightRects(rects) : rects;
}

/**
 * Turn a selection range into the part for one text layer: filtered and
 * merged rects, and the text they cover. Null when no rect survives.
 *
 * `selectionText` is the browser's string for the range. By default it is the
 * text unless filtering removed rects (then the text under the surviving rects
 * is derived; see `SelectionDriverCallbacks.onSelectionEnd`). With
 * `preferDerived` (a range clipped out of a longer selection, whose string may
 * glue lines together) the text under the rects wins whenever it can be
 * derived, and `selectionText` is only the fallback.
 */
export function captureSelectionPart(
  range: Range,
  selectionText: string,
  ctx: SelectionPartContext,
  options: { preferDerived?: boolean } = {}
): SelectionPart | null {
  const { rects: found, dropped } = getSelectionPartRects(range, ctx);
  if (found.length === 0) return null;
  const rects = ctx.merge ? mergeHighlightRects(found) : found;

  // The browser's selection string covers everything selected. When no rect
  // was filtered out it is exactly what the rects cover, and it keeps text
  // that spans several text nodes intact ("Hel" + "lo" stays "Hello").
  // Only when filtering (drag bounds, span validation, container clip)
  // removed rects does the text follow the surviving rects.
  const selectedText = selectionText.replace(/\s+/g, " ").trim();
  let text = selectedText;
  let textStale = false;
  if (options.preferDerived || dropped > 0) {
    const derived = deriveTextFromRects(rects, {
      textLayer: ctx.textLayer,
      scale: ctx.scale,
    });
    if (derived !== null) {
      // Phantom or clipped rects that carry no text must not change the
      // text: when the derived text only differs in whitespace ("Hel lo"
      // vs "Hello"), keep the browser's string.
      const squash = (s: string) => s.replace(/\s+/g, "");
      if (options.preferDerived || squash(derived) !== squash(selectedText)) {
        text = derived;
      }
    } else if (!options.preferDerived) {
      textStale = true; // no layout: the selection string may be too wide
    }
  }

  return { rects, text, textStale };
}

/**
 * Plain HTML text: line rects of the selected text nodes, clipped to the
 * container. Element border boxes (which range.getClientRects() adds for
 * fully selected elements) are never included.
 */
function getTextRects(
  range: Range,
  refRect: DOMRect,
  counter: { dropped: number }
): ViewportRect[] {
  const rects: ViewportRect[] = [];

  for (const rect of getRangeTextRects(range)) {
    const left = Math.max(rect.left, refRect.left);
    const top = Math.max(rect.top, refRect.top);
    const right = Math.min(rect.right, refRect.right);
    const bottom = Math.min(rect.bottom, refRect.bottom);
    if (right - left < 1 || bottom - top < 1) {
      counter.dropped++; // selected text clipped away by the container
      continue;
    }
    rects.push({ left, top, width: right - left, height: bottom - top });
  }

  return rects;
}

/**
 * PDF.js text layers: range client rects filtered by drag bounds and
 * validated against the positioned text spans (drops phantom rects)
 */
function getSpanValidatedRects(
  range: Range,
  refRect: DOMRect,
  ctx: SelectionPartContext,
  counter: { dropped: number }
): DOMRect[] {
  const clientRects = range.getClientRects();
  const containerWidth = refRect.width;
  const containerHeight = refRect.height;

  const spanRects = ctx.spanRects.getRects();
  const hasSpans = spanRects.length > 0;

  const rects: DOMRect[] = [];
  let sizableRects = 0;

  for (let i = 0; i < clientRects.length; i++) {
    const rect = clientRects[i]!;

    // Filter: Zero-size rects (br elements, line breaks)
    if (rect.width < 1 || rect.height < 1) continue;
    sizableRects++;

    // Filter: Rects outside container bounds
    if (
      rect.right < refRect.left ||
      rect.left > refRect.right ||
      rect.bottom < refRect.top ||
      rect.top > refRect.bottom
    ) {
      continue;
    }

    // Filter: Rects outside drag bounds (phantom rects from greedy selection)
    if (!ctx.dragBounds.isRectWithinBounds(rect)) continue;

    // Filter: Container-sized rects (phantom selection covering entire page)
    if (rect.height / containerHeight > 0.5) continue;

    if (hasSpans) {
      // Filter: rect must start on a text span it overlaps...
      const overlapsSpan = spanRects.some(
        (spanRect) =>
          rectsOverlap(rect, spanRect) && isLegitimateTextRect(rect, spanRect)
      );
      // ...or be a connector between adjacent lines
      if (!overlapsSpan && !isVerticallyBetween(rect, spanRects)) continue;
    } else {
      // No spans to validate against: reject oversized rects
      const maxLineHeight = 100 * ctx.scale;
      if (rect.height > maxLineHeight) continue;
      const rectArea = rect.width * rect.height;
      const containerArea = containerWidth * containerHeight;
      if (rectArea > containerArea * 0.5) continue;
    }

    rects.push(rect);
  }

  counter.dropped += sizableRects - rects.length;
  return rects;
}

// =============================================================================
// SELECTION DRIVER
// =============================================================================

export class SelectionDriver {
  private _canvas: HTMLCanvasElement;
  private _textContainer: HTMLElement;
  private _callbacks: SelectionDriverCallbacks;

  // Configuration
  private _scale = 1;
  private _minSelectionLength: number;
  private _clearNativeSelection: boolean;
  private _mergeHighlights: boolean;
  private _validateAgainstSpans: boolean | "auto";

  // State
  private _isEnabled = false;
  private _isSelecting = false;
  private _hasPendingFinalization = false; // Guard against double RAF finalization
  private _useSpanValidation = false; // Resolved per gesture from _validateAgainstSpans
  private _modifiers: DrawModifiers = { shift: false, ctrl: false, alt: false };

  // Domain utilities
  private _dragTracker: DragBoundsTracker;
  private _spanRectsCache: SpanRectsCache;

  // Bound handlers
  private _boundHandleMouseDown: (e: MouseEvent) => void;
  private _boundHandleMouseUp: (e: MouseEvent) => void;
  private _boundHandleMouseMove: (e: MouseEvent) => void;
  private _boundHandleSelectionChange: () => void;

  constructor(
    canvas: HTMLCanvasElement,
    textContainer: HTMLElement,
    callbacks: SelectionDriverCallbacks,
    options: SelectionDriverOptions = {}
  ) {
    this._canvas = canvas;
    this._textContainer = textContainer;
    this._callbacks = callbacks;

    // Configuration
    this._scale = options.scale ?? 1;
    this._minSelectionLength = options.minSelectionLength ?? 1;
    this._clearNativeSelection = options.clearNativeSelection ?? true;
    this._mergeHighlights = options.mergeHighlights ?? true;
    this._validateAgainstSpans = options.validateAgainstSpans ?? "auto";

    // Initialize domain utilities
    this._dragTracker = createDragBoundsTracker();
    this._spanRectsCache = createSpanRectsCache(textContainer);

    // Bind handlers
    this._boundHandleMouseDown = this._handleMouseDown.bind(this);
    this._boundHandleMouseUp = this._handleMouseUp.bind(this);
    this._boundHandleMouseMove = this._handleMouseMove.bind(this);
    this._boundHandleSelectionChange = this._handleSelectionChange.bind(this);
  }

  // ===========================================================================
  // LIFECYCLE
  // ===========================================================================

  /** Enable selection tracking */
  enable(): void {
    if (this._isEnabled) return;
    this._isEnabled = true;

    // Make canvas transparent to pointer events
    this._canvas.style.pointerEvents = "none";

    // Enable text selection on text layer
    // Note: CSS patching (user-select manipulation) was removed because:
    // - user-select only prevents selection START, not EXTENSION
    // - Browser ignores user-select during drag extension
    // - No CSS/JS workaround exists for containing selection
    // - The real fix is post-processing filters (drag bounds, container-size, span validation)
    this._textContainer.style.userSelect = "text";
    this._textContainer.style.cursor = "text";

    // Attach listeners
    this._textContainer.addEventListener(
      "mousedown",
      this._boundHandleMouseDown,
      { capture: true }
    );
    document.addEventListener("mouseup", this._boundHandleMouseUp, {
      capture: true,
    });
    document.addEventListener("mousemove", this._boundHandleMouseMove, {
      passive: true,
    });
    document.addEventListener(
      "selectionchange",
      this._boundHandleSelectionChange
    );
  }

  /** Disable selection tracking */
  disable(): void {
    if (!this._isEnabled) return;
    this._isEnabled = false;

    // Restore canvas pointer events
    this._canvas.style.pointerEvents = "auto";

    // Restore text layer styles
    this._textContainer.style.userSelect = "";
    this._textContainer.style.cursor = "default";

    // Detach listeners
    this._textContainer.removeEventListener(
      "mousedown",
      this._boundHandleMouseDown,
      { capture: true }
    );
    document.removeEventListener("mouseup", this._boundHandleMouseUp, {
      capture: true,
    });
    document.removeEventListener("mousemove", this._boundHandleMouseMove);
    document.removeEventListener(
      "selectionchange",
      this._boundHandleSelectionChange
    );

    // Reset state
    this._isSelecting = false;
    this._spanRectsCache.clear();
    this._dragTracker.reset();
  }

  /** Cleanup resources */
  destroy(): void {
    this.disable();
  }

  // ===========================================================================
  // EVENT HANDLERS
  // ===========================================================================

  private _handleMouseDown(e: MouseEvent): void {
    this._isSelecting = true;
    this._updateModifiers(e);

    // Cancel any pending finalization from previous gesture
    // This handles double-click: click2's mousedown arrives before click1's RAF
    this._hasPendingFinalization = false;

    // Clear span rects cache for fresh calculation
    this._spanRectsCache.clear();
    this._useSpanValidation =
      this._validateAgainstSpans === "auto"
        ? isPositionedTextLayer(this._textContainer)
        : this._validateAgainstSpans;

    // Start tracking drag bounds
    this._dragTracker.start(e.clientY);

    // Notify callback
    const point = this._getPoint(e);
    this._callbacks.onSelectionStart?.(point);
  }

  private _handleMouseMove(e: MouseEvent): void {
    if (!this._isSelecting) return;

    // Update drag bounds tracking
    this._dragTracker.update(e.clientY);
  }

  private _handleMouseUp(e: MouseEvent): void {
    if (!this._isSelecting) return;
    this._isSelecting = false;
    this._updateModifiers(e);

    // Final update of drag bounds
    this._dragTracker.update(e.clientY);

    // Mark pending finalization (guards against double RAF on double-click)
    this._hasPendingFinalization = true;

    // IMPORTANT: Use requestAnimationFrame to allow browser's double-click
    // word selection to complete. The Selection object may not reflect the
    // full word selection immediately after mouseup during a double-click.
    requestAnimationFrame(() => {
      this._finalizeSelection();
    });
  }

  /**
   * Finalize the current selection (called after RAF to allow dblclick selection)
   */
  private _finalizeSelection(): void {
    // Guard against double finalization (can happen on fast double-click
    // where both RAFs run after the word selection is set)
    if (!this._hasPendingFinalization) {
      return;
    }
    this._hasPendingFinalization = false;

    // Capture selection
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) {
      this._endSelection(true);
      return;
    }

    // Check if selection is within our container
    if (!isSelectionWithinContainer(selection, this._textContainer)) {
      this._endSelection(true);
      return;
    }

    // Check minimum selection length
    const text = selection.toString();
    if (text.length < this._minSelectionLength) {
      this._endSelection(true);
      return;
    }

    // Filtered, merged selection rectangles and the text under them
    const part =
      selection.rangeCount > 0
        ? captureSelectionPart(selection.getRangeAt(0), text, this._partContext())
        : null;
    if (!part) {
      this._endSelection(true);
      return;
    }

    // Emit selection
    this._callbacks.onSelectionEnd(part.rects, part.text, {
      textStale: part.textStale,
    });

    // End selection (no cancel callback)
    this._endSelection(false);

    // Clear native selection
    if (this._clearNativeSelection) {
      requestAnimationFrame(() => {
        selection.removeAllRanges();
      });
    }
  }

  private _handleSelectionChange(): void {
    if (!this._isSelecting) return;

    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) return;

    if (!isSelectionWithinContainer(selection, this._textContainer)) return;

    const text = selection.toString();
    if (selection.rangeCount === 0) return;
    const rects = getSelectionPreviewRects(
      selection.getRangeAt(0),
      this._partContext()
    );

    if (rects.length > 0) {
      this._callbacks.onSelectionChange?.(rects, text);
    }
  }

  // ===========================================================================
  // SELECTION PROCESSING
  // ===========================================================================

  /**
   * End the current selection gesture
   */
  private _endSelection(cancelled: boolean): void {
    this._dragTracker.reset();
    if (cancelled) {
      this._callbacks.onSelectionCancel?.();
    }
  }

  /** The text layer's facts for the shared rect and text logic. */
  private _partContext(): SelectionPartContext {
    return {
      textLayer: this._textContainer,
      scale: this._scale,
      spanRects: this._spanRectsCache,
      dragBounds: this._dragTracker,
      validateSpans: this._useSpanValidation,
      merge: this._mergeHighlights,
    };
  }

  // ===========================================================================
  // HELPERS
  // ===========================================================================

  private _updateModifiers(e: MouseEvent): void {
    this._modifiers = {
      shift: e.shiftKey,
      ctrl: e.ctrlKey || e.metaKey,
      alt: e.altKey,
    };
  }

  private _getPoint(e: MouseEvent): Point {
    const canvasRect = this._canvas.getBoundingClientRect();
    return {
      x: (e.clientX - canvasRect.left) / this._scale,
      y: (e.clientY - canvasRect.top) / this._scale,
    };
  }

  // ===========================================================================
  // PUBLIC API
  // ===========================================================================

  /** Check if selection mode is enabled */
  isEnabled(): boolean {
    return this._isEnabled;
  }

  /** Check if currently selecting */
  isSelecting(): boolean {
    return this._isSelecting;
  }

  /** Set scale factor */
  setScale(scale: number): void {
    this._scale = scale;
  }

  /** Get current modifiers */
  getModifiers(): DrawModifiers {
    return { ...this._modifiers };
  }
}

// =============================================================================
// FACTORY
// =============================================================================

/**
 * Create a new SelectionDriver instance
 */
export function createSelectionDriver(
  canvas: HTMLCanvasElement,
  textContainer: HTMLElement,
  callbacks: SelectionDriverCallbacks,
  options?: SelectionDriverOptions
): SelectionDriver {
  return new SelectionDriver(canvas, textContainer, callbacks, options);
}
