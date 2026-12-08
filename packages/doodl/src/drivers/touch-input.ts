/**
 * TouchInput - Touch and pen input for a canvas, through pointer events
 *
 * The mouse has its own events (see MouseDriver: canvas `mousedown`, window
 * `mouseup`). Touch and pen are driven here, by pointer events (the primary
 * pointer only), and only where `createTouchInput` is called: a host that does
 * not call it attaches no pointer or touch listener at all.
 *
 * Once a touch or pen press has been seen, the mouse events the browser
 * derives from it are ignored (`touched()` and `busy()` tell the mouse side),
 * so one press is one gesture.
 *
 * A press the host does not own (`ownsTouch` false: with Select, a finger on
 * empty page space) is left to the browser, so the page scrolls; only a tap
 * (no movement) reaches the callbacks.
 *
 * `touchActionFor` is the other half: what the canvas's `touch-action` is for
 * the tool in use.
 *
 * Internal: not exported from the package.
 */

import { hostHookThrew } from "../report-error";
import type { DrawModifiers, Point } from "../types";

/** A touch or pen press that moves farther than this (CSS px) is not a tap */
const TAP_SLOP = 10;

/**
 * The canvas's `touch-action` (what the browser may do with a finger on it).
 * Drawing tools take every touch: `none`. With Select (and in readOnly) the
 * page scrolls and zooms under a finger (`pageScrolls`); a touch that lands on
 * something to drag is claimed at the finger-down instead (`ownsTouch`), as the
 * browser reads `touch-action` before any script can change it.
 */
export function touchActionFor(pageScrolls: boolean): string {
  return pageScrolls ? "pan-x pan-y pinch-zoom" : "none";
}

export interface TouchInputCallbacks {
  /** A primary touch or pen press is about to be read (before `ownsTouch` is asked); see `MouseDriverCallbacks.onPress` */
  onPress?: (event: MouseEvent, point: Point) => void;
  onStart: (point: Point, modifiers: DrawModifiers) => void;
  onMove: (point: Point, modifiers: DrawModifiers) => void;
  onEnd: (point: Point, modifiers: DrawModifiers) => void;
  /**
   * The browser cancelled the touch or pen gesture that `onStart` began (it
   * took the touch for a scroll or a zoom, or the system interrupted it).
   * `onEnd` does not follow.
   */
  onCancel?: () => void;
}

export interface TouchInputOptions {
  /**
   * Asked at a touch or pen press, with the point under it: whether the
   * gesture belongs to us (true) or to the browser (false, a scroll or a
   * pinch). A press that is ours also stops the browser from scrolling for as
   * long as the finger moves.
   */
  ownsTouch: (point: Point) => boolean;
  /** An event's point on the canvas; the host keeps the event's modifiers */
  read: (e: MouseEvent) => Point;
  /** The modifiers of the latest event `read` took in */
  modifiers: () => DrawModifiers;
  isDisabled: () => boolean;
  /** A mouse gesture is under way (a finger does not break it) */
  isMouseBusy: () => boolean;
}

export interface TouchInput {
  /** Detach every listener */
  destroy(): void;
  /**
   * Stop drawing with the press under way. It stays tracked until it lifts (it
   * may still move: its scroll stays blocked), but it draws nothing more.
   */
  cancel(): void;
  /** A touch or pen gesture of ours is under way */
  isActive(): boolean;
  /** The latest pointer event came from a touch or pen: a mouse event now is its copy */
  touched(): boolean;
  /**
   * A mouse press now is not the mouse's: the latest pointer event came from a
   * touch or pen, or a press of one is still tracked.
   */
  busy(): boolean;
}

export function createTouchInput(
  canvas: HTMLCanvasElement,
  callbacks: TouchInputCallbacks,
  options: TouchInputOptions
): TouchInput {
  const { ownsTouch, read, modifiers, isDisabled, isMouseBusy } = options;

  /** The latest pointer event seen came from a touch or a pen, not a mouse */
  let touched = false;
  /** The touch or pen pointer being tracked (the primary one) */
  let pointerId: number | null = null;
  /** The tracked press is ours (`onStart` ran); false: the browser's, or a tap */
  let owned = false;
  /** `cancel()` dropped the owned press: its touch moves still must not scroll */
  let scrollLock = false;
  /** An unowned press that is a tap so far: where it began, and its point */
  /** (`heard`: the host's hook already heard it, at the finger-down) */
  let tap: { x: number; y: number; point: Point; heard: unknown } | null = null;

  // (A mouse event that follows a touch or pen press is the browser's copy of
  // it, for old pages: `touched` skips it. The pointer event comes first, so
  // the latest one says where a mouse event came from; a mouse event with no
  // pointer event before it, a synthetic one, is the mouse's.)

  function onPointerDown(e: PointerEvent): void {
    touched = e.pointerType !== "mouse";
    // The mouse has its own events. Of touch and pen, the primary pointer
    // only, by its contact button: a second finger draws nothing.
    if (e.pointerType === "mouse" || isDisabled()) return;
    if (!e.isPrimary || e.button !== 0) return;
    // A mouse gesture under way (a touch laptop) is not broken by a finger
    if (isMouseBusy()) return;
    // A press that never ended (no up or cancel came): it is cancelled here
    cancelPointer();

    const point = read(e);
    // The host's hook hears only a touch the view takes (one that may scroll the page
    // reaches it at its tap); a throw in it is reported and drops the press. The hook
    // may change the tool, so who owns the touch is asked again after it (heard once).
    let takes = ownsTouch(point);
    const heard = takes && callbacks.onPress;
    if (heard) {
      if (hostHookThrew(heard, e, point) || isDisabled()) return;
      takes = ownsTouch(point);
    }
    pointerId = e.pointerId;
    attachWindowEvents();

    if (takes) {
      owned = true;
      try {
        // Move and up reach us wherever the finger or pen goes (the window
        // listeners do, where there is no active pointer to capture)
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // a synthetic event
      }
      callbacks.onStart(point, modifiers());
    } else {
      // The browser may take this one for a scroll: only a tap reaches us
      tap = { x: e.clientX, y: e.clientY, point, heard };
    }
  }

  function onPointerMove(e: PointerEvent): void {
    if (e.pointerId !== pointerId || !owned) return;

    callbacks.onMove(read(e), modifiers());
  }

  /** The pointer lifted (a tap, or the end of an owned gesture) or was cancelled */
  function onPointerEnd(e: PointerEvent): void {
    if (e.pointerId !== pointerId) return;
    if (e.type === "pointercancel") return cancelPointer();

    const point = read(e);
    const pressed = tap;
    const wasOwned = owned;
    resetPointer();

    if (
      pressed &&
      Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) <= TAP_SLOP
    ) {
      // A tap: the press and the lift, as a click is (a scroll is not one). The view
      // takes it now: the host's hook hears it here.
      if ((!pressed.heard && hostHookThrew(callbacks.onPress, e, pressed.point)) || isDisabled()) return;
      callbacks.onStart(pressed.point, modifiers());
      callbacks.onEnd(point, modifiers());
    } else if (wasOwned) {
      callbacks.onEnd(point, modifiers());
    }
  }

  /** A mouse moving after a touch makes the mouse events its own again */
  function onCanvasPointerMove(e: PointerEvent): void {
    touched = e.pointerType !== "mouse";
  }

  /**
   * While an owned touch moves, the browser must not scroll or zoom the page.
   * (The first touch move is the last one it lets us stop; `touch-action`
   * does the rest where the tool never scrolls.) A press that `cancel()` ended
   * stays locked until its finger lifts.
   */
  function onTouchMove(e: TouchEvent): void {
    if ((owned || scrollLock) && e.cancelable) e.preventDefault();
  }

  /** Forget the tracked press; no callback (the browser frees its capture) */
  function resetPointer(): void {
    detachWindowEvents();
    pointerId = null;
    owned = scrollLock = false;
    tap = null;
  }

  /** End the tracked press as cancelled: an unowned one began nothing */
  function cancelPointer(): void {
    if (pointerId === null) return;
    const wasOwned = owned;
    resetPointer();
    if (wasOwned) callbacks.onCancel?.();
  }

  function attachWindowEvents(): void {
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerEnd);
    window.addEventListener("pointercancel", onPointerEnd);
  }

  function detachWindowEvents(): void {
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerEnd);
    window.removeEventListener("pointercancel", onPointerEnd);
  }

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onCanvasPointerMove);
  // Not passive: an owned touch stops the browser's scroll (see `onTouchMove`)
  canvas.addEventListener("touchmove", onTouchMove, { passive: false });

  return {
    destroy() {
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onCanvasPointerMove);
      canvas.removeEventListener("touchmove", onTouchMove);
      detachWindowEvents();
    },
    cancel() {
      if (owned) scrollLock = true;
      owned = false;
      tap = null;
    },
    isActive: () => owned,
    touched: () => touched,
    busy: () => touched || pointerId !== null,
  };
}
