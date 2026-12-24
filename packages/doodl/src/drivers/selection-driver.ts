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
 */

import { mergeHighlightRects } from "../shapes/text-highlight/merge";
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
import { textPress } from "./utils/nearest-text";

// =============================================================================
// TYPES
// =============================================================================

export interface SelectionDriverCallbacks {
  /** Called when selection starts */
  onSelectionStart?: (point: Point) => void;
  /** Called as selection changes (for preview) */
  onSelectionChange?: (rects: Bounds[], text: string) => void;
  /** Called when selection is finalized */
  onSelectionEnd: (rects: Bounds[], text: string) => void;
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
  /**
   * Touch and pen (default: false, the mouse only). A finger or a pen drags
   * a selection across the text through pointer events (the primary pointer
   * only), and the text container takes `touch-action: none` while enabled,
   * so the drag does not scroll the page. The mouse events the browser sends
   * after a touch or pen press are ignored. Off: no pointer listener and no
   * `touch-action`. `createDoodl` sets it from its `touch` option.
   */
  touch?: boolean;
}

/** A rect in viewport (client) coordinates */
type ViewportRect = Pick<DOMRect, "left" | "top" | "width" | "height">;

const POINTER_EVENTS = [
  "pointerdown",
  "pointermove",
  "pointerup",
  "pointercancel",
  "contextmenu",
] as const;
const CALLOUT = "-webkit-touch-callout";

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
  private _touch: boolean;

  // Touch and pen (pointer events)
  /** The latest press came from a touch or a pen: its mouse events are copies */
  private _touched = false;
  /** The pointer that makes the selection (the primary one), or null */
  private _pointerId: number | null = null;
  /** The press under way, in the text: from where it began to a point */
  private _press!: ReturnType<typeof textPress>;
  /** The container's own `touch-action` and `-webkit-touch-callout`, put back on disable */
  private _touchAction = "";
  private _callout = "";
  /** The container's own inline `-webkit-user-select`, put back on disable */
  private _webkitUserSelect = "";
  /** The cursor while enabled, the same as the container reads it back, and the container's own */
  private _cursor = "text";
  private _shownCursor = "";
  private _hostCursor = "";
  /** When the last press ended (event time), for a menu that follows the lift */
  private _lifted = -Infinity;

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
  private _boundHandlePointer: (e: PointerEvent) => void;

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
    this._touch = options.touch ?? false;

    // Initialize domain utilities
    this._dragTracker = createDragBoundsTracker();
    this._spanRectsCache = createSpanRectsCache(textContainer);

    // Bind handlers
    this._boundHandleMouseDown = this._handleMouseDown.bind(this);
    this._boundHandleMouseUp = this._handleMouseUp.bind(this);
    this._boundHandleMouseMove = this._handleMouseMove.bind(this);
    this._boundHandleSelectionChange = this._handleSelectionChange.bind(this);
    this._boundHandlePointer = this._handlePointer.bind(this);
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
    // (read before anything is set: Chrome's prefixed name is the same property as the unprefixed one)
    this._webkitUserSelect = this._textContainer.style.getPropertyValue("-webkit-user-select");
    this._textContainer.style.userSelect = "text";
    // (Safari that reads only the prefixed property (before 27.3): a page that sets it to `none` would keep the text unselectable)
    this._textContainer.style.setProperty("-webkit-user-select", "text");
    this._hostCursor = this._textContainer.style.cursor;
    this._showCursor();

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

    if (this._touch) {
      // The browser takes a finger drag for a scroll unless told not to
      const style = this._textContainer.style;
      this._touchAction = style.touchAction;
      this._callout = style.getPropertyValue(CALLOUT);
      style.touchAction = "none";
      // (iOS: a long press would open a callout and select a word)
      style.setProperty(CALLOUT, "none");
      for (const type of POINTER_EVENTS) {
        document.addEventListener(type, this._boundHandlePointer, true);
      }
    }
  }

  /** Disable selection tracking */
  disable(): void {
    if (!this._isEnabled) return;
    this._isEnabled = false;

    // Restore canvas pointer events
    this._canvas.style.pointerEvents = "auto";

    // Restore text layer styles
    this._textContainer.style.userSelect = "";
    if (this._webkitUserSelect) this._textContainer.style.setProperty("-webkit-user-select", this._webkitUserSelect);
    else this._textContainer.style.removeProperty("-webkit-user-select");
    // (one the host set meanwhile stays)
    if (this._cursorShown()) this._textContainer.style.cursor = this._hostCursor;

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

    if (this._touch) {
      const style = this._textContainer.style;
      style.touchAction = this._touchAction;
      style.setProperty(CALLOUT, this._callout);
      for (const type of POINTER_EVENTS) {
        document.removeEventListener(type, this._boundHandlePointer, true);
      }
      // A press under way (the tool changed) leaves no selection of ours
      if (this._pointerId !== null) this._cancelPress();
    }

    // Reset state (and no highlight from a mouse-up a frame ago)
    this._isSelecting = this._hasPendingFinalization = false;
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
    // The copy of a touch or pen press: the pointer events made its selection
    // (default prevented: a pen would otherwise start a native selection too)
    if (this._touched) return e.preventDefault();
    this._begin(e);
  }

  private _begin(e: MouseEvent): void {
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
    // (a mouse moving during a finger gesture is not the finger)
    if (!this._isSelecting || this._pointerId !== null) return;

    // Update drag bounds tracking
    this._dragTracker.update(e.clientY);
  }

  private _handleMouseUp(e: MouseEvent): void {
    // (a mouse button lifting during a finger gesture does not end it; the
    // finger's own lift calls this with `_pointerId` already cleared)
    if (!this._isSelecting || this._pointerId !== null) return;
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

  // A finger or a pen makes no native selection by dragging, so the selection
  // is made here, from the text under the press to the text under the pointer;
  // the rest (preview, finalizing) is the mouse's. (Pointer events precede the
  // mouse events of the same press, so `_touched` says where those came from.)

  private _handlePointer(e: Event): void {
    const p = e as PointerEvent;
    if (e.type === "contextmenu") {
      // A long press asks for a menu, and a callout: not while a finger drags
      // (Windows sends the menu after the lift: a moment after it, either)
      if (this._pointerId !== null || e.timeStamp - this._lifted < 50) {
        e.preventDefault();
      }
    } else if (e.type === "pointerdown") {
      // (composedPath: a text layer in a shadow root hides its spans from `target`)
      if (!e.composedPath().includes(this._textContainer)) return;
      if (this._pointerId !== null) {
        // A second finger, or a mouse press, during a finger gesture changes
        // nothing: the mouse events of the later press are left to the first.
        // A new first finger means the old press ended without a lift (lost).
        if (p.pointerType === "mouse" || !p.isPrimary) return;
        this._cancelPress();
      }
      this._touched = p.pointerType !== "mouse";
      // ...and a finger during a mouse drag does not start its own
      if (!this._touched || !p.isPrimary || p.button !== 0 || this._isSelecting) {
        return;
      }
      this._pointerId = p.pointerId;
      this._press = textPress(this._textContainer);
      this._begin(p);
      this._select(p);
    } else if (p.pointerId === this._pointerId) {
      if (e.type === "pointermove" && p.buttons) return this._select(p);
      // A lift, a cancel, or a move with nothing pressed (the lift was lost)
      this._lifted = e.timeStamp;
      if (e.type === "pointercancel") return this._cancelPress();
      this._pointerId = null;
      this._handleMouseUp(p);
    }
  }

  /** Drop the press under way and its half-made highlight and selection */
  private _cancelPress(): void {
    this._pointerId = null;
    this._isSelecting = this._hasPendingFinalization = false;
    window.getSelection()?.removeAllRanges();
    this._endSelection(true);
  }

  /** Select from where the press began to the text under the pointer, or the nearest to it */
  private _select(e: PointerEvent): void {
    this._dragTracker.update(e.clientY);
    const ends = this._press(e.clientX, e.clientY);
    // (over another page's text: nothing to extend to)
    if (ends) window.getSelection()?.setBaseAndExtent(...ends);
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

    // Capture selection. One outside our container is not ours to mark or to
    // clear: a right click here leaves what is selected elsewhere on the page
    const selection = window.getSelection();
    if (
      !selection ||
      selection.isCollapsed ||
      !isSelectionWithinContainer(selection, this._textContainer)
    ) {
      this._endSelection(true);
      return;
    }

    // Filtered selection rectangles: none if the selection is too short
    const text = selection.toString();
    let rects =
      text.length < this._minSelectionLength ? [] : this._getSelectionRects(selection);

    // Merge overlapping/adjacent rects if enabled
    if (this._mergeHighlights) {
      rects = mergeHighlightRects(rects);
    }

    // Emit selection, or cancel it
    if (rects.length > 0) this._callbacks.onSelectionEnd(rects, text);
    this._endSelection(rects.length === 0);

    // Clear native selection, also when nothing in it could be marked (but not
    // the one of a press that began, or also ended, in the meantime)
    if (this._clearNativeSelection) {
      requestAnimationFrame(() => {
        if (!this._isSelecting && !this._hasPendingFinalization) selection.removeAllRanges();
      });
    }
  }

  private _handleSelectionChange(): void {
    if (!this._isSelecting) return;

    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) return;

    if (!isSelectionWithinContainer(selection, this._textContainer)) return;

    const text = selection.toString();
    let rects = this._getSelectionRects(selection);

    if (rects.length > 0) {
      // Merge for preview as well
      if (this._mergeHighlights) {
        rects = mergeHighlightRects(rects);
      }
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

  /**
   * Get filtered selection rectangles in logical (unscaled) container
   * coordinates
   */
  private _getSelectionRects(selection: Selection): Bounds[] {
    if (selection.rangeCount === 0) return [];

    const range = selection.getRangeAt(0);
    const refRect = this._textContainer.getBoundingClientRect();
    const rects = this._useSpanValidation
      ? this._getSpanValidatedRects(range, refRect)
      : this._getTextRects(range, refRect);

    return rects.map((rect) => ({
      x: (rect.left - refRect.left) / this._scale,
      y: (rect.top - refRect.top) / this._scale,
      width: rect.width / this._scale,
      height: rect.height / this._scale,
    }));
  }

  /**
   * Plain HTML text: line rects of the selected text nodes, clipped to the
   * container. Element border boxes (which range.getClientRects() adds for
   * fully selected elements) are never included.
   */
  private _getTextRects(range: Range, refRect: DOMRect): ViewportRect[] {
    const rects: ViewportRect[] = [];

    for (const rect of getRangeTextRects(range)) {
      const left = Math.max(rect.left, refRect.left);
      const top = Math.max(rect.top, refRect.top);
      const right = Math.min(rect.right, refRect.right);
      const bottom = Math.min(rect.bottom, refRect.bottom);
      if (right - left < 1 || bottom - top < 1) continue;
      rects.push({ left, top, width: right - left, height: bottom - top });
    }

    return rects;
  }

  /**
   * PDF.js text layers: range client rects filtered by drag bounds and
   * validated against the positioned text spans (drops phantom rects)
   */
  private _getSpanValidatedRects(range: Range, refRect: DOMRect): DOMRect[] {
    const clientRects = range.getClientRects();
    const containerWidth = refRect.width;
    const containerHeight = refRect.height;

    const spanRects = this._spanRectsCache.getRects();
    const hasSpans = spanRects.length > 0;

    const rects: DOMRect[] = [];

    for (let i = 0; i < clientRects.length; i++) {
      const rect = clientRects[i]!;

      // Filter: Zero-size rects (br elements, line breaks)
      if (rect.width < 1 || rect.height < 1) continue;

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
      if (!this._dragTracker.isRectWithinBounds(rect)) continue;

      // Filter: Container-sized rects (phantom selection covering entire page)
      if (rect.height / containerHeight > 0.5) continue;

      if (hasSpans) {
        // Filter: rect must start on a text span it overlaps...
        const overlapsSpan = spanRects.some(
          (spanRect) =>
            rectsOverlap(rect, spanRect) &&
            isLegitimateTextRect(rect, spanRect)
        );
        // ...or be a connector between adjacent lines
        if (!overlapsSpan && !isVerticallyBetween(rect, spanRects)) continue;
      } else {
        // No spans to validate against: reject oversized rects
        const maxLineHeight = 100 * this._scale;
        if (rect.height > maxLineHeight) continue;
        const rectArea = rect.width * rect.height;
        const containerArea = containerWidth * containerHeight;
        if (rectArea > containerArea * 0.5) continue;
      }

      rects.push(rect);
    }

    return rects;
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

  /**
   * The cursor over the text container while enabled, a CSS value (the browser's text cursor until
   * it is set). `disable` puts back the container's own; one the host set meanwhile stays.
   */
  setCursor(cursor: string): void {
    const shown = this._isEnabled && this._cursorShown();
    this._cursor = cursor;
    if (shown) this._showCursor();
  }

  private _showCursor(): void {
    const { style } = this._textContainer;
    // Cleared first: a value the browser refuses would leave the last one standing
    style.cursor = "";
    style.cursor = this._cursor;
    this._shownCursor = style.cursor;
  }

  private _cursorShown(): boolean {
    return this._textContainer.style.cursor === this._shownCursor;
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
