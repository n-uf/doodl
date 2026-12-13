/**
 * MouseDriver - Handles pointer input for canvas interactions
 *
 * Responsibilities:
 * - Attaching/detaching mouse event listeners (canvas `mousedown`, window
 *   `mouseup`)
 * - Coordinate conversion (client → canvas) and modifier keys, through
 *   `pointer-math`
 * - Managing window-level listeners during drag operations
 *
 * The mouse is driven by mouse events. Touch and pen are driven by pointer
 * events (the primary pointer only) by a touch input, made when the
 * `ownsTouch` option is given; with no `ownsTouch` the driver does not look at
 * pointer events at all, as before. Once a touch or pen press has been seen,
 * the mouse events the browser derives from it are ignored, so one press is
 * one gesture. See touch-input.ts for the touch rules.
 */

import { hostHookThrew } from "../report-error";
import type { DrawModifiers, Point } from "../types";
import { createView, type View } from "../view";
import { clientToCanvas, modifiersOf } from "./pointer-math";
import { createTouchInput, type TouchInput } from "./touch-input";

// =============================================================================
// TYPES
// =============================================================================

export interface MouseDriverCallbacks {
  /**
   * A primary press is about to be taken (mouse, or a touch or pen with
   * `ownsTouch`): called before the driver reads it as a press, so what this
   * changes (a tool, a selection, the shapes) is what `onStart` sees. The
   * press goes on unless the driver was disabled or destroyed meanwhile.
   */
  onPress?: (event: MouseEvent, point: Point) => void;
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

/**
 * The driver without the touch input: whoever makes one gives it (`createTouch`), or `ownsTouch`
 * does nothing. A page view runs on this one, so a doodl without touch does not carry the touch
 * code. Internal: not exported from the package; `MouseDriver` is the complete one.
 */
export class MouseInput {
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
  /** Touch and pen (pointer events): only made with the `ownsTouch` option */
  private _touch: TouchInput | undefined;

  // Bound handlers (for cleanup)
  private _boundHandleMouseDown: (e: MouseEvent) => void;
  private _boundHandleMouseMove: (e: MouseEvent) => void;
  private _boundHandleMouseUp: (e: MouseEvent) => void;
  private _boundHandleDblClick: (e: MouseEvent) => void;
  private _boundHandleCanvasMouseMove: (e: MouseEvent) => void;

  constructor(
    canvas: HTMLCanvasElement,
    callbacks: MouseDriverCallbacks,
    options: MouseDriverOptions = {},
    createTouch?: typeof createTouchInput
  ) {
    this._canvas = canvas;
    this._callbacks = callbacks;
    this._view = options.view ?? createView({ scale: options.scale });
    this._disabled = options.disabled ?? false;
    this._clamp = options.clamp ?? true;
    this._logicalSizeProvider = options.getLogicalSize;

    // Bind handlers
    this._boundHandleMouseDown = this._handleMouseDown.bind(this);
    this._boundHandleMouseMove = this._handleMouseMove.bind(this);
    this._boundHandleMouseUp = this._handleMouseUp.bind(this);
    this._boundHandleDblClick = this._handleDblClick.bind(this);
    this._boundHandleCanvasMouseMove = this._handleCanvasMouseMove.bind(this);

    // Attach canvas events, the mouse's first, then touch and pen's
    this._attachEvents();
    if (options.ownsTouch) {
      this._touch = createTouch?.(canvas, callbacks, {
        ownsTouch: options.ownsTouch,
        read: (e) => this._read(e),
        modifiers: () => this._modifiers,
        isDisabled: () => this._disabled,
        isMouseBusy: () => this._isActive,
      });
    }
  }

  // ===========================================================================
  // LIFECYCLE
  // ===========================================================================

  /** Cleanup and detach all event listeners */
  destroy(): void {
    // a press hook that destroys the instance ends its press
    this._disabled = true;
    this._detachEvents();
    this._detachWindowEvents();
    this._touch?.destroy();
  }

  private _attachEvents(): void {
    this._canvas.addEventListener("mousedown", this._boundHandleMouseDown);
    this._canvas.addEventListener("dblclick", this._boundHandleDblClick);
    this._canvas.addEventListener(
      "mousemove",
      this._boundHandleCanvasMouseMove
    );
  }

  private _detachEvents(): void {
    this._canvas.removeEventListener("mousedown", this._boundHandleMouseDown);
    this._canvas.removeEventListener("dblclick", this._boundHandleDblClick);
    this._canvas.removeEventListener(
      "mousemove",
      this._boundHandleCanvasMouseMove
    );
  }

  private _attachWindowEvents(): void {
    window.addEventListener("mousemove", this._boundHandleMouseMove);
    window.addEventListener("mouseup", this._boundHandleMouseUp);
  }

  private _detachWindowEvents(): void {
    window.removeEventListener("mousemove", this._boundHandleMouseMove);
    window.removeEventListener("mouseup", this._boundHandleMouseUp);
  }

  // ===========================================================================
  // COORDINATE CONVERSION
  // ===========================================================================

  /**
   * Take an event in: its modifiers are kept (`getModifiers`) and its point
   * on the canvas is returned, clamped to the LOGICAL bounds (logical size /
   * scale).
   */
  private _read(e: MouseEvent): Point {
    this._modifiers = modifiersOf(e);
    return clientToCanvas(
      this._canvas,
      this._view,
      e.clientX,
      e.clientY,
      this._clamp ? this._getLogicalSize() : undefined
    );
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

  // ===========================================================================
  // EVENT HANDLERS
  // ===========================================================================

  private _handleMouseDown(e: MouseEvent): void {
    // Only the primary button draws, selects and drags
    if (this._disabled || e.button !== 0) return;
    // The mouse event a touch or pen press leaves behind: already handled.
    // A finger or pen gesture under way (a touch laptop) is not broken either.
    if (this._touch?.busy()) return;

    const point = this._read(e);
    // a throw in the host's hook is reported and drops the press
    if (hostHookThrew(this._callbacks.onPress, e, point) || this._disabled) return;

    this._isActive = true;
    this._attachWindowEvents();

    this._callbacks.onStart(point, this._modifiers);
  }

  private _handleMouseMove(e: MouseEvent): void {
    if (!this._isActive || this._disabled) return;

    const point = this._read(e);

    this._callbacks.onMove(point, this._modifiers);
  }

  private _handleMouseUp(e: MouseEvent): void {
    if (!this._isActive) return;

    const point = this._read(e);

    this._isActive = false;
    this._detachWindowEvents();

    this._callbacks.onEnd(point, this._modifiers);
  }

  private _handleDblClick(e: MouseEvent): void {
    if (this._disabled) return;

    const point = this._read(e);

    this._callbacks.onDblClick(point, this._modifiers);
  }

  /**
   * Handle canvas mousemove (fires onHover when not dragging)
   * Used for multi-click tools like polygon that need cursor tracking between clicks
   */
  private _handleCanvasMouseMove(e: MouseEvent): void {
    if (this._disabled) return;
    // Only fire hover when NOT actively dragging (dragging uses window mousemove)
    if (this.isActive()) return;
    if (this._touch?.touched()) return;

    const point = this._read(e);

    this._callbacks.onHover?.(point, this._modifiers);
  }

  // ===========================================================================
  // PUBLIC API
  // ===========================================================================

  /** Check if a drag operation is in progress (a mouse drag, or a touch or pen gesture of ours) */
  isActive(): boolean {
    return this._isActive || !!this._touch?.isActive();
  }

  /** Get current modifier state */
  getModifiers(): DrawModifiers {
    return { ...this._modifiers };
  }

  /**
   * Set scale factor for coordinate conversion. With a shared `view` this
   * changes the scale every reader of it sees, and redraws nothing: the owner
   * of the view (the `Doodl`) sets the scale and redraws.
   */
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
    this._touch?.cancel();
  }
}

export class MouseDriver extends MouseInput {
  constructor(
    canvas: HTMLCanvasElement,
    callbacks: MouseDriverCallbacks,
    options?: MouseDriverOptions
  ) {
    super(canvas, callbacks, options, createTouchInput);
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
