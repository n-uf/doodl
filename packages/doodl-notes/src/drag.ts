/**
 * One drag model for every piece of the overlay that can be moved: the dock, the comment box, an open note, the list
 * and the import panel (all through `movable`/`draggable`), and the pin (through `draggable`).
 *
 * - What starts a drag is decided by the piece (`grab`): its grip, or its header, or its empty frame. Never a button, a
 *   field, text, a scroll area, or a mark while idle; a button is only grabbed when the piece says so (the pin is one).
 * - A press has to move 4 px before it is a drag, so a click is still a click; the click that ends a real drag is
 *   swallowed. Only the main button starts one.
 * - A press on a grab area does not move the focus (the caret stays in a comment field being typed in), and a drag that
 *   starts while the focus is on the page moves it to the piece's grip, inside the overlay's shadow root.
 * - Esc cancels a drag in progress and puts the piece back (`escapeDrag`, called by the overlay's key handling, which
 *   reads keys on its own elements only: a drag adds no key listener of its own, so with the shortcuts off nothing
 *   listens on the window). While a drag is on, the page does not scroll (wheel) or select text.
 * - Arrow keys move a focused grip by 16 px, 64 with Shift (`nudgeKey`, called by the overlay's key handling for keys
 *   that come from its own elements, so a key typed in the page's fields is never read). On the dock's grip Home and
 *   Enter put it back; Enter and Space do nothing on the others (and do not scroll the page).
 * - Taking a piece off (`destroy`) cancels a drag in progress, and nothing is written after it.
 * - `movable` is the common case: the piece is moved with the CSS `translate` property, kept on screen (8 px margin),
 *   and clamped again when the window is resized.
 */

import { el } from "./dom";
import { icon } from "./icons";

/** How far a press has to move before it is a drag (px). */
export const DRAG_THRESHOLD = 4;
/** What an arrow key moves a piece by (px), and with Shift. */
export const MOVE_STEP = 16;
export const MOVE_STEP_BIG = 64;
/** The space kept between a piece and the window's edge (px). */
export const SCREEN_MARGIN = 8;

/** The size of the window's visible area (the viewport without its scrollbars), in px. */
export function viewportSize(doc: Document): { width: number; height: number } {
  const win = doc.defaultView as Window;
  return { width: doc.documentElement.clientWidth || win.innerWidth, height: doc.documentElement.clientHeight || win.innerHeight };
}

/** `n` kept between `lo` and `hi`; `lo` wins when there is no room for both. */
export const clampTo = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));

export interface DragHooks {
  /** A drag (or one keyboard move) starts: take note of where the piece is. */
  begin?(): void;
  /** The piece is dragged this far from where it was at `begin` (px). `pointer` is where the pointer is (viewport px); a key's step has none. */
  move(dx: number, dy: number, pointer?: { x: number; y: number }): void;
  /** The drag ended where it is (`"pointer"`), or one keyboard move did (`"keys"`: a piece that snaps does not, for these small steps). */
  end?(by: "pointer" | "keys"): void;
  /** Esc: put the piece back. Default: `move(0, 0)`. */
  cancel?(): void;
}

export interface DraggableOptions extends DragHooks {
  /** Whether a press on this element can start a drag. */
  grab(target: Element): boolean;
  /** The focusable grip: arrow keys move the piece from it (see `nudgeKey`), and it takes the focus when a drag starts from the page. */
  keys?: HTMLElement;
  /** Home and Enter on the grip: put the piece back (only the dock has one). */
  home?(): void;
}

/** The drag that is on now (past the 4 px), if any: one at a time. */
let active: { cancel(): void } | undefined;
/** The grips that arrow keys move, and how each moves its piece (and what Home and Enter do there, if anything). */
const nudges = new WeakMap<Element, { nudge(dx: number, dy: number): void; home?: () => void }>();
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** A drag is on (a piece, a pin or a note's text is being moved). */
export const dragOn = (): boolean => active !== undefined;

/** Esc while a drag is on: cancel it, and let nothing else act on the key. True when it was used. */
export function escapeDrag(event: KeyboardEvent): boolean {
  if (!active || event.key !== "Escape" || event.isComposing) return false;
  event.preventDefault();
  event.stopImmediatePropagation();
  active.cancel();
  return true;
}

/**
 * A key on a focused grip: an arrow moves the piece by 16 px (Shift: 64); Home and Enter put the dock back; Enter and
 * Space do nothing on the others, and do not scroll the page. Only for a key whose origin is a grip of ours (inside
 * the overlay's shadow root), so it is never a key typed in the page. True when the key was used.
 */
export function nudgeKey(event: KeyboardEvent): boolean {
  const origin = event.composedPath()[0];
  const grip = origin instanceof Element ? nudges.get(origin) : undefined;
  if (!grip || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return false;
  const arrow = ARROWS[event.key];
  const reset = event.key === "Home" || event.key === "Enter";
  // (Home, Enter and Space are swallowed on every grip, whether or not they do anything there: Space and Home would scroll the page.)
  if (!arrow && !reset && event.key !== " ") return false;
  event.preventDefault();
  event.stopPropagation();
  if (arrow) {
    const step = event.shiftKey ? MOVE_STEP_BIG : MOVE_STEP;
    grip.nudge(arrow[0] * step, arrow[1] * step);
  } else if (reset) grip.home?.();
  return true;
}

/** Make `piece` draggable by what `options.grab` accepts. Returns a way to take it off again (a drag in progress is cancelled). */
export function draggable(piece: HTMLElement, options: DraggableOptions): { destroy(): void } {
  const doc = piece.ownerDocument;
  const win = doc.defaultView as Window;
  /** Ends the drag that is on (or the press that may become one) without a trace: the piece is put back, the listeners go. */
  let abort: (() => void) | undefined;

  // A press on a grab area does not take the focus (a caret in a comment field stays where it was).
  const onMouseDown = (event: MouseEvent): void => {
    if (event.button === 0 && event.target instanceof Element && options.grab(event.target)) event.preventDefault();
  };

  const onDown = (event: PointerEvent): void => {
    const { target } = event;
    if (event.button !== 0 || !event.isPrimary || active || !(target instanceof Element) || !options.grab(target)) return;
    const id = event.pointerId;
    const x0 = event.clientX;
    const y0 = event.clientY;
    let dragging = false;
    let moved = false;
    const me = {
      cancel(): void {
        if (!dragging) return;
        (options.cancel ?? (() => options.move(0, 0)))();
        stopDragging();
      },
    };
    const block = (e: Event): void => e.preventDefault();
    // The one click that ends a drag, if the browser sends one; a second click is the person's.
    const swallowClick = (e: Event): void => {
      e.preventDefault();
      e.stopImmediatePropagation();
      win.removeEventListener("click", swallowClick, true);
    };
    function stopDragging(): void {
      if (!dragging) return;
      dragging = false;
      doc.removeEventListener("selectstart", block, true);
      win.removeEventListener("wheel", block, true);
      piece.classList.remove("dragging");
      try {
        piece.releasePointerCapture(id);
      } catch {
        // Not captured any more.
      }
      if (active === me) active = undefined;
    }
    function detach(): void {
      abort = undefined;
      win.removeEventListener("pointermove", onMove, true);
      win.removeEventListener("pointerup", onUp, true);
      win.removeEventListener("pointercancel", onCancel, true);
    }
    function onMove(e: PointerEvent): void {
      if (e.pointerId !== id) return;
      // The button was let go where nobody saw it (outside the window): that is the end of it.
      if (e.pointerType === "mouse" && e.buttons === 0) return onUp(e);
      const dx = e.clientX - x0;
      const dy = e.clientY - y0;
      if (!dragging) {
        if (moved || Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
        dragging = moved = true;
        active = me;
        options.begin?.();
        piece.classList.add("dragging");
        try {
          piece.setPointerCapture(id);
        } catch {
          // The pointer is gone already; the window listeners still see the rest.
        }
        // The page does not select text or scroll under a drag.
        doc.addEventListener("selectstart", block, true);
        win.addEventListener("wheel", block, { capture: true, passive: false });
        // Esc is read on the overlay's own elements (no key listener is added for it): when the focus is on the page, it
        // moves to the grip (the piece itself for a pin), without scrolling. A caret in one of our fields stays.
        const root = piece.getRootNode() as ShadowRoot;
        if (!root.activeElement) (options.keys ?? piece).focus({ preventScroll: true });
      }
      if (dragging) options.move(dx, dy, { x: e.clientX, y: e.clientY });
    }
    function onUp(e: PointerEvent): void {
      if (e.pointerId !== id) return;
      const was = dragging;
      stopDragging();
      detach();
      if (was) options.end?.("pointer");
      if (moved) {
        // The click that ends a drag is not a click (it would open the note, press the button under the pointer).
        win.addEventListener("click", swallowClick, true);
        win.setTimeout(() => win.removeEventListener("click", swallowClick, true), 50);
      }
    }
    function onCancel(e: PointerEvent): void {
      if (e.pointerId !== id) return;
      me.cancel();
      detach();
    }
    abort = () => {
      // Put the piece back if it was being dragged, and let go of the window: nothing is written (`end` is not called).
      me.cancel();
      detach();
    };
    win.addEventListener("pointermove", onMove, true);
    win.addEventListener("pointerup", onUp, true);
    win.addEventListener("pointercancel", onCancel, true);
  };

  piece.addEventListener("mousedown", onMouseDown);
  piece.addEventListener("pointerdown", onDown);
  const grip = options.keys;
  if (grip) {
    nudges.set(grip, {
      nudge(dx, dy) {
        options.begin?.();
        options.move(dx, dy);
        options.end?.("keys");
      },
      ...(options.home ? { home: options.home } : {}),
    });
  }
  return {
    destroy() {
      abort?.();
      piece.removeEventListener("mousedown", onMouseDown);
      piece.removeEventListener("pointerdown", onDown);
      if (grip) nudges.delete(grip);
    },
  };
}

/**
 * The grip: a small focusable handle of 2 × 3 dots (`aria-label` says what it moves). Arrow keys move the piece from
 * it; on the dock's (`resets`), Home and Enter put it back.
 */
export function gripFor(doc: Document, label: string, resets = false): HTMLSpanElement {
  const made = el<HTMLSpanElement>(doc, "span", { className: "grip", tabIndex: 0 }, icon(doc, "grip", 20));
  made.setAttribute("role", "button");
  made.setAttribute("aria-label", label);
  made.setAttribute("aria-keyshortcuts", `ArrowLeft ArrowRight ArrowUp ArrowDown${resets ? " Home Enter" : ""}`);
  made.title = `${label} (drag, or use the arrow keys${resets ? "; Home puts it back" : ""})`;
  return made;
}

/** A press on this element is on something to press, not on empty frame: a button, a field, a link. */
export const interactive = (target: Element): boolean => target.closest("button,input,textarea,select,a,[contenteditable]") !== null;

export interface MovableOptions {
  /** The grip: it moves the piece with the arrow keys, and a press on it drags. */
  grip: HTMLElement;
  /** The header (or other areas) a press on which drags: anything in them that is not a button or a field. */
  handles?: readonly Element[];
  /** A press on the piece's own padding drags too (default true; not for a scroll area, whose scrollbar is there). */
  frame?: boolean;
  /**
   * The piece was moved by the person: `"drag"` at every step of a drag, `"settled"` when it ended (a drop, Esc, or one
   * arrow key). Not called for `clamp` or `shiftBy`, which the caller makes itself.
   */
  moved?(phase: "drag" | "settled"): void;
}

export interface Movable {
  /** Where the piece is from where it was put (px). */
  shift(): { x: number; y: number };
  /** Put it back on screen (after the window or the piece changed size or place). */
  clamp(): void;
  /** Move the piece a little more (kept on screen). */
  shiftBy(dx: number, dy: number): void;
  destroy(): void;
}

/**
 * Make a floating piece movable: it keeps its own place (the caller's `left`/`top`, or its place in a column) and is
 * moved by `translate` from there, kept inside the window with an 8 px margin, and clamped again on a resize and
 * whenever `clamp` is called (the caller placed it again). Not stored: the piece is gone when it closes.
 */
export function movable(piece: HTMLElement, { grip, handles = [], frame = true, moved }: MovableOptions): Movable {
  const doc = piece.ownerDocument;
  const win = doc.defaultView as Window;
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  const set = (nx: number, ny: number): void => {
    const rect = piece.getBoundingClientRect();
    if (rect.width || rect.height) {
      const { width, height } = viewportSize(doc);
      // Where the piece would be without its shift: the rectangle read now holds it.
      const [bx, by] = [rect.left - x, rect.top - y];
      nx = clampTo(nx, SCREEN_MARGIN - bx, width - SCREEN_MARGIN - (bx + rect.width));
      ny = clampTo(ny, SCREEN_MARGIN - by, height - SCREEN_MARGIN - (by + rect.height));
    }
    [x, y] = [nx, ny];
    piece.style.translate = x || y ? `${x}px ${y}px` : "";
  };
  const clamp = (): void => set(x, y);
  const inside = (target: Element): boolean => (target === piece ? frame : handles.some((area) => area.contains(target)));
  const drag = draggable(piece, {
    grab: (target) => target === grip || grip.contains(target) || (inside(target) && !interactive(target)),
    keys: grip,
    begin() {
      [sx, sy] = [x, y];
    },
    move(dx, dy) {
      set(sx + dx, sy + dy);
      moved?.("drag");
    },
    end: () => moved?.("settled"),
    cancel() {
      set(sx, sy);
      moved?.("settled");
    },
  });
  win.addEventListener("resize", clamp, { passive: true });
  return {
    shift: () => ({ x, y }),
    clamp,
    shiftBy: (dx, dy) => set(x + dx, y + dy),
    destroy() {
      drag.destroy();
      win.removeEventListener("resize", clamp);
    },
  };
}
