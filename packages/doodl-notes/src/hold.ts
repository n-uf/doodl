/**
 * Hold ⌘ (Ctrl off the Mac) for Select: while the modifier is held with a drawing tool (or Highlight) on, the overlay
 * acts as Select, and the tool is back when it is let go. A spring-loaded Select; the tool chosen is not changed.
 *
 * What starts it, and when:
 * - the modifier's own key, held for `HOLD_DELAY_MS` with no other key pressed meanwhile (Cmd+Z, Cmd+C and the rest
 *   are shortcuts, not a Select, and nothing flickers for them);
 * - a press with the modifier on it (`metaKey`, or `ctrlKey` off the Mac), at once: it is read from the press itself, so
 *   it works when the key went down somewhere the overlay did not see (and with the focus in a comment field). The press
 *   is the Select's: it is handed to the canvas that Select has now.
 * A press with the modifier that is the overlay's own (the bar, a box) starts nothing; one on a note's number starts the
 * hold and is the number's own (a click opens its note, as with Select). The key alone starts nothing while a press
 * without it is down (a text being selected on the page). A drawing under way (a stroke, a
 * pen's line) is never switched, and a press that went down under the modifier is a Select gesture to its end, also when
 * the key is let go first (`busy`).
 *
 * What ends it: the modifier's key up, a key or a pointer move without the modifier on it (the key up was lost), a press
 * without it, the window losing focus or
 * the page hiding (the key up goes to another app on Cmd+Tab). Nothing here stops, prevents or changes a key event:
 * the site's and the browser's shortcuts keep working.
 *
 * This module only watches; what "acting as Select" is, is the overlay's (`start`, `end`).
 */

/** How long the modifier is held alone before the overlay starts acting as Select. */
export const HOLD_DELAY_MS = 120;

export interface HoldHooks {
  /** A hold may start now: adding, a tool other than Select, no stroke under way, and (for a press) the press is not the bar's or a box's. */
  can(press?: Event): boolean;
  /** This press starts the hold but is not handed to the canvas: a number of a note takes its press itself. */
  keeps(press: Event): boolean;
  /** Act as Select (the tool changes to it, with the marks of the notes shown). */
  start(): void;
  /** The drawing tool is back. */
  end(): void;
  /** A press on a mark (a move or a resize) is under way: a hold that ends waits for it to end. */
  busy(): boolean;
  /** The canvas that takes the presses now, to hand a press to. */
  canvas(): HTMLElement | undefined;
}

export interface Hold {
  /** Listen (adding, with the shortcuts on) or not; not listening ends a hold that is on, without calling `end`. */
  enable(on: boolean): void;
  /** A key went down (the overlay's key listener says so, first: see the listeners). Never stops or prevents it. */
  keydown(event: KeyboardEvent): void;
  /** A key went up (also from the overlay's key-up listener, which hides keys typed in its fields from the rest). */
  keyup(event: KeyboardEvent): void;
  /** The overlay acts as Select now because of the modifier. */
  readonly acting: boolean;
  destroy(): void;
}

export function watchHold(mac: boolean, hooks: HoldHooks): Hold {
  /** The modifier is down (as far as we know). */
  let down = false;
  /** Select is on because of it. */
  let acting = false;
  /** Let go while a gesture under way: the tool comes back when it is over. */
  let pending = false;
  /** A press without the modifier is down (a text being selected on the page with Highlight, say): the key alone starts nothing meanwhile. */
  let plain = false;
  let timer: number | undefined;

  const isModifier = (event: KeyboardEvent): boolean => (mac ? event.key === "Meta" : event.key === "Control");
  const modified = (event: KeyboardEvent | MouseEvent): boolean => (mac ? event.metaKey : event.ctrlKey);

  /**
   * The key-up listener is on only while the modifier is down (from its key down or a press with it to its release), so a
   * session with nothing held has no key listener of its own on the window besides the overlay's one.
   */
  let upListening = false;
  const listenUp = (want: boolean): void => {
    if (want === upListening) return;
    upListening = want;
    window[want ? "addEventListener" : "removeEventListener"]("keyup", onKeyUp as EventListener, true);
  };

  const disarm = (): void => {
    if (timer !== undefined) window.clearTimeout(timer);
    timer = undefined;
  };
  const begin = (): boolean => {
    if (acting || !hooks.can()) return false;
    acting = true;
    hooks.start();
    return true;
  };
  /** The modifier is up (or gone): Select ends now, or when the gesture under way does. */
  const release = (): void => {
    down = false;
    listenUp(false);
    disarm();
    if (!acting) return;
    if (hooks.busy()) {
      pending = true;
      return;
    }
    acting = false;
    pending = false;
    hooks.end();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (isModifier(event)) {
      if (event.repeat) return;
      // (Pressed again in the middle of a gesture that it was let go in: the hold goes on, and does not end with the gesture.)
      pending = false;
      down = true;
      listenUp(true);
      if (acting || !hooks.can()) return;
      disarm();
      timer = window.setTimeout(() => {
        timer = undefined;
        if (down && !plain) begin();
      }, HOLD_DELAY_MS);
      return;
    }
    // Another key with it is a shortcut (Cmd+Z, Cmd+C, the browser's own): not a Select. A key that comes with no
    // modifier on it while one is down means the modifier's key up was lost.
    disarm();
    if ((acting || down) && !modified(event)) release();
  };
  const onKeyUp = (event: KeyboardEvent): void => {
    if (isModifier(event) || (down && !modified(event))) release();
  };
  /** The pointer moves with no modifier on it while one is down or Select is on because of it: its key up was lost. */
  const onMove = (event: PointerEvent): void => {
    if ((acting || down) && !modified(event)) release();
  };
  const onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    if (!modified(event)) {
      plain = true;
      // A press with no modifier on it: if Select is on because of one, its key up was lost, and the press is the drawing tool's.
      if (acting && !hooks.busy()) {
        release();
        if (!acting && hooks.can(event)) handOver(event);
      }
      return;
    }
    // (A press that is the bar's or a box's starts nothing, and leaves the key's own timer as it was.)
    if (!acting && !hooks.can(event)) return;
    down = true;
    listenUp(true);
    disarm();
    if (acting) return;
    if (begin() && !hooks.keeps(event)) handOver(event);
  };
  /**
   * The press goes to the canvas that the tool has now, which may be a new one (the page was what it was aimed at, or the
   * canvas of the tool that went). The mouse events that follow go to whatever is under the pointer then: the new canvas.
   */
  const handOver = (event: PointerEvent): void => {
    const target = hooks.canvas();
    if (!target || event.composedPath()[0] === target) return;
    event.stopImmediatePropagation();
    // (The core reads no pointer event, but the overlay's own listeners on the window do: the note text being edited on the
    // page is saved by the press that goes away from it, `pressAway` in `note-label.ts`, which this stop hid from it.)
    target.dispatchEvent(new PointerEvent(event.type, event));
    // The mouse press that follows is aimed at what the pointer event was (a canvas that is gone, or the page): it goes to
    // the new canvas too, which the core reads it from.
    const mouse = (down: MouseEvent): void => {
      window.removeEventListener("mousedown", mouse, true);
      const now = hooks.canvas();
      if (!now || down.composedPath()[0] === now) return;
      // (What was under the pointer, a link say, does not take the focus: the press is the canvas's.)
      down.preventDefault();
      down.stopImmediatePropagation();
      now.dispatchEvent(new MouseEvent("mousedown", down));
    };
    window.addEventListener("mousedown", mouse, true);
    window.setTimeout(() => window.removeEventListener("mousedown", mouse, true), 100);
  };
  /** A press ended: a hold that was let go during it ends now (after the gesture's own end has run). */
  const onPointerEnd = (): void => {
    plain = false;
    if (!pending) return;
    window.setTimeout(() => {
      if (pending && !hooks.busy()) {
        pending = false;
        acting = false;
        hooks.end();
      }
    }, 0);
  };
  /** The key up goes elsewhere (another app, another tab): the modifier is up. */
  const onLost = (event?: Event): void => {
    // (A capturing listener on the window sees every element's blur too: only the window's own counts.)
    if (event?.type === "blur" && event.target !== window) return;
    release();
    // A gesture that cannot end any more (its release went elsewhere) does not hold the tool.
    if (pending && !hooks.busy()) onPointerEnd();
  };
  const onHidden = (): void => {
    if (document.hidden) onLost();
  };

  let on = false;
  // (The key down is not listened to here: the overlay's own key listener, which is first and hides the keys typed in its
  // fields from the rest, hands every key down to `keydown`. A key up is listened to only while the modifier is down (see
  // `listenUp`), but the overlay's key-up listener for its fields and its list may be before it and hides it, so it hands
  // it over as well (`keyup`, which is safe to call twice).)
  const listeners: [EventTarget, string, EventListener][] = [
    [window, "pointermove", onMove as EventListener],
    [window, "pointerdown", onPointerDown as EventListener],
    [window, "pointerup", onPointerEnd],
    [window, "pointercancel", onPointerEnd],
    [window, "mouseup", onPointerEnd],
    [window, "blur", onLost as EventListener],
    [document, "visibilitychange", onHidden],
  ];
  const enable = (want: boolean): void => {
    if (want === on) return;
    on = want;
    for (const [target, type, handler] of listeners) target[want ? "addEventListener" : "removeEventListener"](type, handler, true);
    if (!want) {
      disarm();
      listenUp(false);
      down = false;
      acting = false;
      pending = false;
      plain = false;
    }
  };

  return {
    enable,
    keydown: (event) => {
      if (on) onKeyDown(event);
    },
    keyup: (event) => {
      if (on) onKeyUp(event);
    },
    get acting() {
      return acting;
    },
    destroy: () => enable(false),
  };
}
