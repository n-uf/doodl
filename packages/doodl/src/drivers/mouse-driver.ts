/**
 * MouseDriver - Handles pointer input for canvas interactions
 *
 * Responsibilities:
 * - Attaching/detaching mouse and pointer event listeners
 * - Coordinate conversion (client → canvas)
 * - Tracking modifier keys (shift, ctrl, alt)
 * - Managing window-level listeners during drag operations
 *
 * The mouse is driven by mouse events. Touch and pen are driven by pointer
 * events (the primary pointer only) when the `ownsTouch` option is given; with
 * no `ownsTouch` the driver does not look at pointer events at all, as before.
 * Once a touch or pen press has been seen, the mouse events the browser
 * derives from it are ignored, so one press is one gesture.
 *
 * A touch or pen press the host does not own (`ownsTouch` false: with Select,
 * a finger on empty page space) leaves the gesture to the browser, so the
 * page scrolls; only a tap (no movement) reaches the callbacks.
 */

import type { DrawModifiers, Point } from "../types";
import { createView, type View } from "../view";

/** A touch or pen press that moves farther than this (CSS px) is not a tap */
const TAP_SLOP = 10;

// =============================================================================
// TYPES
// =============================================================================

export interface MouseDriverCallbacks {
  onStart: (point: Point, modifiers: DrawModifiers) => void;
  onMove: (point: Point, modifiers: DrawModifiers) => void;
  onEnd: (point: Point, modifiers: DrawModifiers) => void;
  onDblClick: (point: Point, modifiers: DrawModifiers) => void;
  /** Called on mouse move when not dragging (for multi-click tools like polygon) */
  onHover?: (point: Point, modifiers: DrawModifiers) => void;
  /**
   * The browser cancelled the touch or pen gesture that `onStart` began (it
   * took the touch for a scroll or a zoom, or the system interrupted it).
   * `onEnd` does not follow.
   */
  onCancel?: () => void;
}

export interface MouseDriverOptions {
  /** Scale factor for coordinate conversion */
  scale?: number;
  /** Whether interactions are disabled */
  disabled?: boolean;
  /** Clamp points to canvas bounds (default: true) */
  clamp?: boolean;
  /**
   * Logical (CSS pixel, unscaled) canvas size, used for clamping.
   * Default: the canvas's own width and height.
   *
   * With high-DPI rendering `canvas.width` is the PHYSICAL size, rounded
   * from logical * dpr, so it cannot be divided back exactly at a fractional
   * ratio. Pass the size the render driver recorded. Read on every pointer
   * event, so it follows setDimensions().
   */
  getLogicalSize?: () => { width: number; height: number };
  /**
   * Turns touch and pen on. Asked at a touch or pen press, with the point
   * under it: whether the gesture belongs to us (true) or to the browser
   * (false, a scroll or a pinch). A press that is ours also stops the
   * browser from scrolling for as long as the finger moves. The mouse is never
   * asked. Not given (the default): pointer events are ignored, and a touch
   * reaches the callbacks only as the mouse events the browser sends after it.
   */
  ownsTouch?: (point: Point) => boolean;
  /**
   * The view that holds the scale and the logical size (shared with the
   * render driver, which records the size). Given: `scale` is not read, and
   * the size is the view's unless `getLogicalSize` is given. Not given: the
   * driver makes its own from `scale`.
   * @internal
   */
  view?: View;
}

// =============================================================================
// MOUSE DRIVER
// =============================================================================

export class MouseDriver {
  private _canvas: HTMLCanvasElement;
  private _callbacks: MouseDriverCallbacks;

  // State
  private _isActive = false;
  private _view: View;
  private _disabled = false;
  private _clamp = true;
  private _logicalSizeProvider:
    | (() => { width: number; height: number })
    | undefined;
  private _modifiers: DrawModifiers = { shift: false, ctrl: false, alt: false };
  private _ownsTouch: ((point: Point) => boolean) | undefined;

  // Touch and pen (pointer events)
  /** The latest pointer event seen came from a touch or a pen, not a mouse */
  private _touched = false;
  /** The touch or pen pointer being tracked (the primary one) */
  private _pointerId: number | null = null;
  /** The tracked press is ours (`onStart` ran); false: the browser's, or a tap */
  private _pointerOwned = false;
  /** `cancel()` dropped the owned press: its touch moves still must not scroll */
  private _scrollLock = false;
  /** An unowned press that is a tap so far: where it began, and its point */
  private _tap: { x: number; y: number; point: Point } | null = null;

  // Bound handlers (for cleanup)
  private _boundHandleMouseDown: (e: MouseEvent) => void;
  private _boundHandleMouseMove: (e: MouseEvent) => void;
  private _boundHandleMouseUp: (e: MouseEvent) => void;
  private _boundHandleDblClick: (e: MouseEvent) => void;
  private _boundHandleCanvasMouseMove: (e: MouseEvent) => void;
  private _boundHandlePointerDown: (e: PointerEvent) => void;
  private _boundHandlePointerMove: (e: PointerEvent) => void;
  private _boundHandlePointerEnd: (e: PointerEvent) => void;
  private _boundHandleCanvasPointerMove: (e: PointerEvent) => void;
  private _boundHandleTouchMove: (e: TouchEvent) => void;

  constructor(
    canvas: HTMLCanvasElement,
    callbacks: MouseDriverCallbacks,
    options: MouseDriverOptions = {}
  ) {
    this._canvas = canvas;
    this._callbacks = callbacks;
    this._view = options.view ?? createView({ scale: options.scale });
    this._disabled = options.disabled ?? false;
    this._clamp = options.clamp ?? true;
    this._logicalSizeProvider = options.getLogicalSize;
    this._ownsTouch = options.ownsTouch;

    // Bind handlers
    this._boundHandleMouseDown = this._handleMouseDown.bind(this);
    this._boundHandleMouseMove = this._handleMouseMove.bind(this);
    this._boundHandleMouseUp = this._handleMouseUp.bind(this);
    this._boundHandleDblClick = this._handleDblClick.bind(this);
    this._boundHandleCanvasMouseMove = this._handleCanvasMouseMove.bind(this);
    this._boundHandlePointerDown = this._handlePointerDown.bind(this);
    this._boundHandlePointerMove = this._handlePointerMove.bind(this);
    this._boundHandlePointerEnd = this._handlePointerEnd.bind(this);
    this._boundHandleCanvasPointerMove =
      this._handleCanvasPointerMove.bind(this);
    this._boundHandleTouchMove = this._handleTouchMove.bind(this);

    // Attach canvas events
    this._attachEvents();
  }

  // ===========================================================================
  // LIFECYCLE
  // ===========================================================================

  /** Cleanup and detach all event listeners */
  destroy(): void {
    this._detachEvents();
    this._detachWindowEvents();
    this._detachPointerWindowEvents();
  }

  private _attachEvents(): void {
    this._canvas.addEventListener("mousedown", this._boundHandleMouseDown);
    this._canvas.addEventListener("dblclick", this._boundHandleDblClick);
    this._canvas.addEventListener(
      "mousemove",
      this._boundHandleCanvasMouseMove
    );
    if (!this._ownsTouch) return;
    this._canvas.addEventListener("pointerdown", this._boundHandlePointerDown);
    this._canvas.addEventListener(
      "pointermove",
      this._boundHandleCanvasPointerMove
    );
    // Not passive: an owned touch stops the browser's scroll (see
    // `_handleTouchMove`)
    this._canvas.addEventListener("touchmove", this._boundHandleTouchMove, {
      passive: false,
    });
  }

  private _detachEvents(): void {
    this._canvas.removeEventListener("mousedown", this._boundHandleMouseDown);
    this._canvas.removeEventListener("dblclick", this._boundHandleDblClick);
    this._canvas.removeEventListener(
      "mousemove",
      this._boundHandleCanvasMouseMove
    );
    this._canvas.removeEventListener(
      "pointerdown",
      this._boundHandlePointerDown
    );
    this._canvas.removeEventListener(
      "pointermove",
      this._boundHandleCanvasPointerMove
    );
    this._canvas.removeEventListener("touchmove", this._boundHandleTouchMove);
  }

  private _attachWindowEvents(): void {
    window.addEventListener("mousemove", this._boundHandleMouseMove);
    window.addEventListener("mouseup", this._boundHandleMouseUp);
  }

  private _detachWindowEvents(): void {
    window.removeEventListener("mousemove", this._boundHandleMouseMove);
    window.removeEventListener("mouseup", this._boundHandleMouseUp);
  }

  private _attachPointerWindowEvents(): void {
    window.addEventListener("pointermove", this._boundHandlePointerMove);
    window.addEventListener("pointerup", this._boundHandlePointerEnd);
    window.addEventListener("pointercancel", this._boundHandlePointerEnd);
  }

  private _detachPointerWindowEvents(): void {
    window.removeEventListener("pointermove", this._boundHandlePointerMove);
    window.removeEventListener("pointerup", this._boundHandlePointerEnd);
    window.removeEventListener("pointercancel", this._boundHandlePointerEnd);
  }

  // ===========================================================================
  // COORDINATE CONVERSION
  // ===========================================================================

  private _getCanvasPoint(clientX: number, clientY: number): Point {
    const rect = this._canvas.getBoundingClientRect();
    const { scale } = this._view;
    let x = (clientX - rect.left) / scale;
    let y = (clientY - rect.top) / scale;

    if (this._clamp) {
      // Clamp to LOGICAL bounds (logical size / scale)
      const size = this._getLogicalSize();
      const logicalWidth = size.width / scale;
      const logicalHeight = size.height / scale;
      x = Math.max(0, Math.min(logicalWidth, x));
      y = Math.max(0, Math.min(logicalHeight, y));
    }

    return { x, y };
  }

  private _getLogicalSize(): { width: number; height: number } {
    const size = this._logicalSizeProvider?.() ?? this._view;
    if (
      size &&
      Number.isFinite(size.width) &&
      Number.isFinite(size.height)
    ) {
      return size;
    }
    return { width: this._canvas.width, height: this._canvas.height };
  }

  private _updateModifiers(e: MouseEvent): void {
    this._modifiers = {
      shift: e.shiftKey,
      ctrl: e.ctrlKey || e.metaKey,
      alt: e.altKey,
    };
  }

  // ===========================================================================
  // EVENT HANDLERS
  // ===========================================================================

  private _handleMouseDown(e: MouseEvent): void {
    // Only the primary button draws, selects and drags
    if (this._disabled || e.button !== 0) return;
    // The mouse event a touch or pen press leaves behind: already handled.
    // A finger or pen gesture under way (a touch laptop) is not broken either.
    if (this._touched || this._pointerId !== null) return;

    this._updateModifiers(e);
    const point = this._getCanvasPoint(e.clientX, e.clientY);

    this._isActive = true;
    this._attachWindowEvents();

    this._callbacks.onStart(point, this._modifiers);
  }

  private _handleMouseMove(e: MouseEvent): void {
    if (!this._isActive || this._disabled) return;

    this._updateModifiers(e);
    const point = this._getCanvasPoint(e.clientX, e.clientY);

    this._callbacks.onMove(point, this._modifiers);
  }

  private _handleMouseUp(e: MouseEvent): void {
    if (!this._isActive) return;

    this._updateModifiers(e);
    const point = this._getCanvasPoint(e.clientX, e.clientY);

    this._isActive = false;
    this._detachWindowEvents();

    this._callbacks.onEnd(point, this._modifiers);
  }

  private _handleDblClick(e: MouseEvent): void {
    if (this._disabled) return;

    this._updateModifiers(e);
    const point = this._getCanvasPoint(e.clientX, e.clientY);

    this._callbacks.onDblClick(point, this._modifiers);
  }

  /**
   * Handle canvas mousemove (fires onHover when not dragging)
   * Used for multi-click tools like polygon that need cursor tracking between clicks
   */
  private _handleCanvasMouseMove(e: MouseEvent): void {
    if (this._disabled) return;
    // Only fire hover when NOT actively dragging (dragging uses window mousemove)
    if (this._isActive) return;
    if (this._touched) return;

    this._updateModifiers(e);
    const point = this._getCanvasPoint(e.clientX, e.clientY);

    this._callbacks.onHover?.(point, this._modifiers);
  }

  // ===========================================================================
  // TOUCH AND PEN (pointer events)
  // ===========================================================================

  // (A mouse event that follows a touch or pen press is the browser's copy of
  // it, for old pages: `_touched` skips it. The pointer event comes first, so
  // the latest one says where a mouse event came from; a mouse event with no
  // pointer event before it, a synthetic one, is the mouse's.)

  private _handlePointerDown(e: PointerEvent): void {
    this._touched = e.pointerType !== "mouse";
    // The mouse has its own events. Of touch and pen, the primary pointer
    // only, by its contact button: a second finger draws nothing.
    if (e.pointerType === "mouse" || this._disabled) return;
    if (!e.isPrimary || e.button !== 0) return;
    // A mouse gesture under way (a touch laptop) is not broken by a finger
    if (this._isActive && this._pointerId === null) return;
    // A press that never ended (no up or cancel came): it is cancelled here
    this._cancelPointer();

    this._updateModifiers(e);
    const point = this._getCanvasPoint(e.clientX, e.clientY);
    this._pointerId = e.pointerId;
    this._attachPointerWindowEvents();

    if (this._ownsTouch!(point)) {
      this._pointerOwned = true;
      this._isActive = true;
      try {
        // Move and up reach us wherever the finger or pen goes (the window
        // listeners do, where there is no active pointer to capture)
        this._canvas.setPointerCapture(e.pointerId);
      } catch {
        // a synthetic event
      }
      this._callbacks.onStart(point, this._modifiers);
    } else {
      // The browser may take this one for a scroll: only a tap reaches us
      this._tap = { x: e.clientX, y: e.clientY, point };
    }
  }

  private _handlePointerMove(e: PointerEvent): void {
    if (e.pointerId !== this._pointerId || !this._pointerOwned) return;

    this._updateModifiers(e);
    this._callbacks.onMove(
      this._getCanvasPoint(e.clientX, e.clientY),
      this._modifiers
    );
  }

  /** The pointer lifted (a tap, or the end of an owned gesture) or was cancelled */
  private _handlePointerEnd(e: PointerEvent): void {
    if (e.pointerId !== this._pointerId) return;
    if (e.type === "pointercancel") return this._cancelPointer();

    this._updateModifiers(e);
    const point = this._getCanvasPoint(e.clientX, e.clientY);
    const tap = this._tap;
    const owned = this._pointerOwned;
    this._resetPointer();

    if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) <= TAP_SLOP) {
      // A tap: the press and the lift, as a click is (a scroll is not one)
      this._callbacks.onStart(tap.point, this._modifiers);
      this._callbacks.onEnd(point, this._modifiers);
    } else if (owned) {
      this._callbacks.onEnd(point, this._modifiers);
    }
  }

  /** A mouse moving after a touch makes the mouse events its own again */
  private _handleCanvasPointerMove(e: PointerEvent): void {
    this._touched = e.pointerType !== "mouse";
  }

  /**
   * While an owned touch moves, the browser must not scroll or zoom the page.
   * (The first touch move is the last one it lets us stop; `touch-action`
   * does the rest where the tool never scrolls.) A press that `cancel()` ended
   * stays locked until its finger lifts.
   */
  private _handleTouchMove(e: TouchEvent): void {
    if ((this._pointerOwned || this._scrollLock) && e.cancelable) {
      e.preventDefault();
    }
  }

  /** Forget the tracked touch or pen press; no callback (the browser frees its capture) */
  private _resetPointer(): void {
    this._detachPointerWindowEvents();
    // (only a press's own gesture ends: a mouse gesture is not ended by it)
    if (this._pointerId !== null) this._isActive = false;
    this._pointerId = null;
    this._pointerOwned = this._scrollLock = false;
    this._tap = null;
  }

  /** End the tracked press as cancelled: an unowned one began nothing */
  private _cancelPointer(): void {
    if (this._pointerId === null) return;
    const owned = this._pointerOwned;
    this._resetPointer();
    if (owned) this._callbacks.onCancel?.();
  }

  // ===========================================================================
  // PUBLIC API
  // ===========================================================================

  /** Check if a drag operation is in progress */
  isActive(): boolean {
    return this._isActive;
  }

  /** Get current modifier state */
  getModifiers(): DrawModifiers {
    return { ...this._modifiers };
  }

  /** Set scale factor for coordinate conversion */
  setScale(scale: number): void {
    this._view.scale = scale;
  }

  /** Enable/disable mouse interactions */
  setDisabled(disabled: boolean): void {
    this._disabled = disabled;
    if (disabled) this.cancel();
  }

  /** Enable/disable clamping to canvas bounds */
  setClamp(clamp: boolean): void {
    this._clamp = clamp;
  }

  /** Cancel current drag operation */
  cancel(): void {
    if (this._isActive) {
      this._isActive = false;
      this._detachWindowEvents();
    }
    // A touch or pen press stays tracked until it lifts (it may still move:
    // its scroll stays blocked), but it draws nothing more
    if (this._pointerOwned) this._scrollLock = true;
    this._pointerOwned = false;
    this._tap = null;
  }
}

/**
 * Create a new MouseDriver instance
 */
export function createMouseDriver(
  canvas: HTMLCanvasElement,
  callbacks: MouseDriverCallbacks,
  options?: MouseDriverOptions
): MouseDriver {
  return new MouseDriver(canvas, callbacks, options);
}
