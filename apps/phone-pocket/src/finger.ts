/**
 * The mouse is the finger, in a framed page. The page gets touch input wherever the visitor uses the mouse, so it does
 * what it does on a phone, tool by tool and gesture by gesture; and this module does what the browser would do with a
 * finger: scroll, run on after the finger is lifted, and make a click of a tap.
 *
 * How: the mouse's own events are stopped at the window, and pointer events of type "touch" and touch events are sent
 * in their place, to the same element. A drag past the slop is the page's own if its `touch-action` says so or it
 * prevents the first `touchmove`; else it scrolls, and the page hears `pointercancel`. After a tap the page gets the
 * mouse events a browser makes of it, and the click is the browser's own one, trusted as ever.
 *
 * Fields and scrollbars keep the mouse as it is. So do the wheel, a trackpad, a pen, a real finger and other buttons.
 * Attach it on every load of the frame, and again when a page comes back from the browser's cache (`pageshow` with
 * `persisted`): it lets go of a page that is left. The page has nothing to do or undo. One of another origin is left alone.
 */

import { SLOP, flingDistance, flingTime, panAxes, pansAt, releaseSpeed, scrollerFor, type Axis, type Layer, type Pans, type Sample } from "./finger-rules";

type Realm = Window & typeof globalThis;

export interface FingerOptions {
  /** Which events are the visitor's own input. Default: the trusted ones. (A test has no trusted events.) */
  isInput?: (event: Event) => boolean;
}

export interface Finger {
  /** Ends what is under way (a press, a fling) and takes the spot away at once. The next move of the mouse brings it back. */
  rest: () => void;
  detach: () => void;
}

/** What the mouse edits or drags by itself. */
const FIELDS =
  "input:not([type=button],[type=submit],[type=reset],[type=image],[type=checkbox],[type=radio],[type=file],[type=color]), textarea, select, option, [contenteditable]:not([contenteditable=false])";
/** Where a text caret is the better pointer. */
const TEXT_FIELDS = "input:not([type=button],[type=submit],[type=reset],[type=image],[type=checkbox],[type=radio],[type=file],[type=color],[type=range]), textarea, [contenteditable]:not([contenteditable=false])";

const POINTER_EVENTS = ["pointerdown", "pointermove", "pointerup", "pointercancel", "pointerover", "pointerout", "pointerenter", "pointerleave", "gotpointercapture", "lostpointercapture"] as const;
const MOUSE_EVENTS = ["mousedown", "mousemove", "mouseup", "mouseover", "mouseout", "mouseenter", "mouseleave"] as const;

/** `undecided`: a tap so far. `page`: a drag of the page's own. `pan`: it scrolls. `spent`: ended while the button is still down. */
type Phase = "undecided" | "page" | "pan" | "spent";

interface Press {
  phase: Phase;
  /** Where the finger went down; a touch stays with its element. */
  target: Element;
  /** Where its pointer events go now: the element the page captured it with, else `target`. */
  over: Element;
  path: Element[];
  layers: Layer<Element>[];
  pans: Pans;
  /** The page took the touch at once (it prevented `touchstart`). */
  taken: boolean;
  /** The press stopped a fling: no click comes of it. */
  stopped: boolean;
  start: Sample;
  last: PointerEvent;
  samples: Sample[];
  /** The mouse's click count, for the mouse events of a tap. */
  detail: number;
  pan: Pan | null;
}
interface Pan {
  scroller: Element | null;
  axes: Axis[];
  /** The scroll position to the fraction, which the element's own may round. */
  at: Record<Axis, number>;
}

const noop = () => {};

/** The page's window if this page may reach into it. */
function reach(win: Window): Realm | null {
  try {
    return win.document.documentElement ? (win as Realm) : null;
  } catch {
    return null;
  }
}

export function attachFinger(win: Window, { isInput = (e) => e.isTrusted }: FingerOptions = {}): Finger {
  const view = reach(win);
  if (!view) return { rest: noop, detach: noop };
  const doc = view.document;
  const off = new view.AbortController();
  /** The events sent from here. */
  const made = new WeakSet<Event>();
  const spot = createSpot(doc);

  let press: Press | null = null;
  /** The mouse is what the visitor uses now; a real finger's mouse events are its own. */
  let mouse = false;
  /** A press the mouse keeps (a field, a scrollbar, another button), until it is let go. */
  let native = false;
  /** Our press has begun, and its `mousedown` is still to come. */
  let claimed = false;
  /** A press was ended while the button may still be down: its release is no click. */
  let dropped = false;
  /** The click that comes with this release, in the same turn, is no click. */
  let swallow = false;
  let stopFling: (() => boolean) | null = null;

  const isOwn = (e: Event) => !made.has(e) && isInput(e);
  const stop = (e: Event) => e.stopImmediatePropagation();
  const calm = () => view.matchMedia("(prefers-reduced-motion: reduce)").matches;
  /** For this turn only: a release that makes no click (outside the frame, say) must not cost the next one. */
  function swallowClick(): void {
    swallow = true;
    view!.setTimeout(() => {
      swallow = false;
    }, 0);
  }
  /** Moves and the release reach the page wherever they happen, as a finger's do. */
  function capture(p: Press, e: PointerEvent): void {
    try {
      (p.target.isConnected ? p.target : doc.documentElement).setPointerCapture(e.pointerId);
    } catch {
      // no active pointer: it was let go meanwhile
    }
  }

  // ── what the page hears ──
  function send(target: EventTarget, event: Event): boolean {
    made.add(event);
    return target.dispatchEvent(event);
  }
  const common = (e: MouseEvent) => ({
    view,
    composed: true,
    clientX: e.clientX,
    clientY: e.clientY,
    screenX: e.screenX,
    screenY: e.screenY,
    ctrlKey: e.ctrlKey,
    shiftKey: e.shiftKey,
    altKey: e.altKey,
    metaKey: e.metaKey,
  });
  /** A finger's pointer event. It has the mouse's own `pointerId`, so the page can capture it. */
  function pointer(type: string, target: Element, e: PointerEvent, more: PointerEventInit = {}): boolean {
    const down = type === "pointerdown" || type === "pointermove";
    return send(
      target,
      new view!.PointerEvent(type, {
        ...common(e),
        bubbles: true,
        cancelable: type !== "pointercancel",
        pointerId: e.pointerId,
        pointerType: "touch",
        isPrimary: true,
        width: 28,
        height: 28,
        pressure: down ? 0.5 : 0,
        button: type === "pointermove" ? -1 : 0,
        buttons: down ? 1 : 0,
        ...more,
      }),
    );
  }
  function enter(p: Press, e: PointerEvent): void {
    pointer("pointerover", p.target, e);
    for (const el of [...p.path].reverse()) pointer("pointerenter", el, e, { bubbles: false, cancelable: false });
  }
  function leave(p: Press, e: PointerEvent): void {
    pointer("pointerout", p.target, e);
    for (const el of p.path) pointer("pointerleave", el, e, { bubbles: false, cancelable: false });
  }
  /** A finger's touch event; true when the page prevented it. */
  function touch(type: "touchstart" | "touchmove" | "touchend" | "touchcancel", p: Press, e: PointerEvent, cancelable = true): boolean {
    const lifted = type === "touchend" || type === "touchcancel";
    const init = { ...common(e), bubbles: true, cancelable: cancelable && type !== "touchcancel" };
    let event: Event;
    // Safari on a desktop has no such constructors, Firefox only with a touch screen: an event of that name then
    if (typeof view!.Touch === "function" && typeof view!.TouchEvent === "function") {
      const point = new view!.Touch({ identifier: 0, target: p.target, clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY, pageX: e.pageX, pageY: e.pageY, radiusX: 14, radiusY: 14, force: 0.5 });
      event = new view!.TouchEvent(type, { ...init, touches: lifted ? [] : [point], targetTouches: lifted ? [] : [point], changedTouches: [point] });
    } else {
      event = new view!.UIEvent(type, init);
      const point = { identifier: 0, target: p.target, clientX: e.clientX, clientY: e.clientY, pageX: e.pageX, pageY: e.pageY, screenX: e.screenX, screenY: e.screenY };
      const list = lifted ? [] : [point];
      for (const [name, value] of Object.entries({ touches: list, targetTouches: list, changedTouches: [point] })) Object.defineProperty(event, name, { value });
    }
    send(p.target, event);
    return event.defaultPrevented;
  }
  /** The element the browser gives an event of the captured pointer to. (Asked while the event is on its way.) */
  const aimed = (e: PointerEvent): Element => {
    const first = e.composedPath()[0];
    return first instanceof view!.Element ? first : doc.documentElement;
  };
  /**
   * The browser takes the touch away: `pointercancel`, and the pointer leaves. A page may let go of the capture on it,
   * and the capture is ours too: it is taken again.
   */
  function takeAway(p: Press, e: PointerEvent): void {
    pointer("pointercancel", p.over.isConnected ? p.over : p.target, e);
    leave(p, e);
    if (press === p) capture(p, e);
  }

  // ── a press ──
  function begin(e: PointerEvent): void {
    const flying = stopFling?.() ?? false;
    swallow = claimed = dropped = false;
    const path = e.composedPath().filter((n): n is Element => n instanceof view!.Element);
    const target = path[0];
    native = e.button !== 0 || !target || path.some((el) => el.matches(FIELDS)) || onScrollbar(target, e, view!);
    if (native || !target) return;
    stop(e);
    claimed = true;
    if (!doc.hasFocus()) view!.focus();
    const layers = layersOf(path, view!);
    const start = { t: e.timeStamp, x: e.clientX, y: e.clientY };
    // read before the page hears of it: a browser goes by the `touch-action` it finds at the press
    const p: Press = { phase: "undecided", target, over: target, path, layers, pans: pansAt(layers), taken: false, stopped: flying, start, last: e, samples: [start], detail: 1, pan: null };
    press = p;
    capture(p, e);
    spot.press(true);
    enter(p, e);
    pointer("pointerdown", target, e);
    p.taken = touch("touchstart", p, e);
  }

  function move(p: Press, e: PointerEvent): void {
    p.last = e;
    p.over = aimed(e);
    if (p.phase === "spent") return;
    p.samples.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
    if (p.samples.length > 64) p.samples.shift();
    if (p.phase === "pan") {
      touch("touchmove", p, e, false);
      if (press === p) scrollBy(p.pan!, p.samples.at(-1)!, p.samples.at(-2)!);
      return;
    }
    pointer("pointermove", p.over, e);
    if (press !== p || p.phase !== "undecided") {
      if (press === p && p.phase === "page") touch("touchmove", p, e);
      return;
    }
    const dx = e.clientX - p.start.x;
    const dy = e.clientY - p.start.y;
    const far = Math.hypot(dx, dy);
    if (far < SLOP) return;
    const kept = touch("touchmove", p, e) || p.taken;
    if (press !== p || p.phase !== "undecided") return;
    const axes = kept ? [] : panAxes(dx, dy, p.pans);
    const [main] = axes;
    if (!main) {
      p.phase = "page";
      return;
    }
    p.phase = "pan";
    takeAway(p, e);
    if (press !== p) return;
    // measured again: the page may have moved something since the press
    const layers = layersOf(p.path.filter((el) => el.isConnected), view!);
    const scroller = scrollerFor(layers, main, main === "x" ? -dx : -dy)?.target ?? null;
    p.pan = { scroller, axes, at: { x: scroller?.scrollLeft ?? 0, y: scroller?.scrollTop ?? 0 } };
    // the slop is lost, as under a finger: the page does not jump by it
    const lost = SLOP / far;
    scrollBy(p.pan, { t: 0, x: e.clientX, y: e.clientY }, { t: 0, x: p.start.x + dx * lost, y: p.start.y + dy * lost });
  }

  /** Moves the scroller with the finger, from `from` to `to`; at its end it waits there. */
  function scrollBy(pan: Pan, to: Sample, from: Sample): void {
    const { scroller } = pan;
    if (!scroller) return;
    const range = rangeOf(scroller, view!);
    for (const axis of pan.axes) pan.at[axis] = Math.min(range[axis].max, Math.max(range[axis].min, pan.at[axis] - (to[axis] - from[axis])));
    scrollTo(scroller, pan);
  }
  function scrollTo(scroller: Element, { at, axes }: Pick<Pan, "at" | "axes">): void {
    scroller.scrollTo({ ...(axes.includes("x") ? { left: at.x } : {}), ...(axes.includes("y") ? { top: at.y } : {}), behavior: "instant" });
  }

  function end(p: Press, e: PointerEvent): void {
    press = null;
    spot.press(false);
    if (p.phase !== "undecided") swallowClick();
    if (p.phase === "spent") return;
    if (p.phase === "pan") {
      touch("touchend", p, e, false);
      if (!calm()) fling(p, e.timeStamp);
      return;
    }
    const target = aimed(e);
    pointer("pointerup", target, e);
    leave(p, e);
    const prevented = touch("touchend", p, e) || p.taken;
    if (p.phase === "page") return;
    // a tap. The click that follows is the mouse's own.
    if (prevented || p.stopped) swallowClick();
    else tap(p, e);
  }

  /** The mouse events a browser makes of a tap, and the focus that goes with them. */
  function tap(p: Press, e: PointerEvent): void {
    const target = p.target.isConnected ? p.target : aimed(e);
    const event = (type: string, buttons = 0) => new view!.MouseEvent(type, { ...common(e), bubbles: true, cancelable: true, button: 0, buttons, detail: type === "mousedown" || type === "mouseup" ? p.detail : 0 });
    send(target, event("mouseover"));
    send(target, event("mousemove"));
    if (send(target, event("mousedown", 1))) focusAt(p.path, doc, view!);
    send(target, event("mouseup"));
  }

  /** Ends the press as a browser does when it takes the touch away. The button may still be down. */
  function cancel(gone: boolean): void {
    const p = press;
    if (!p) return;
    const was = p.phase;
    p.phase = "spent";
    p.pan = null;
    // (a page that scrolls has had its `pointercancel`)
    if (was === "undecided" || was === "page") takeAway(p, p.last);
    if (was !== "spent") touch("touchcancel", p, p.last);
    if (!gone) return;
    press = null;
    dropped = true;
    spot.press(false);
  }

  /** The scroll runs on, slower and slower, until it ends, something stops it, or the page scrolls otherwise. */
  function fling(p: Press, now: number): void {
    const scroller = p.pan?.scroller;
    if (!scroller) return;
    const speed = releaseSpeed(p.samples, now);
    const { axes } = p.pan!;
    for (const axis of ["x", "y"] as const) if (!axes.includes(axis)) speed[axis] = 0;
    const lasts = Math.max(flingTime(speed.x), flingTime(speed.y));
    if (!lasts) return;
    const from = { ...p.pan!.at };
    let began: number | null = null;
    let shown = { x: scroller.scrollLeft, y: scroller.scrollTop };
    let frame = view!.requestAnimationFrame(step);
    const done = () => {
      view!.cancelAnimationFrame(frame);
      stopFling = null;
      return true;
    };
    stopFling = done;
    function step(time: number): void {
      began ??= time;
      const ms = time - began;
      if (!scroller!.isConnected || Math.abs(scroller!.scrollLeft - shown.x) > 2 || Math.abs(scroller!.scrollTop - shown.y) > 2) return void done();
      const range = rangeOf(scroller!, view!);
      const at = { x: from.x - flingDistance(speed.x, ms), y: from.y - flingDistance(speed.y, ms) };
      const free = axes.some((axis) => speed[axis] !== 0 && at[axis] > range[axis].min && at[axis] < range[axis].max);
      for (const axis of axes) at[axis] = Math.min(range[axis].max, Math.max(range[axis].min, at[axis]));
      scrollTo(scroller!, { at, axes });
      shown = { x: scroller!.scrollLeft, y: scroller!.scrollTop };
      if (ms >= lasts || !free) return void done();
      frame = view!.requestAnimationFrame(step);
    }
  }

  // ── the visitor's input ──
  function onPointer(event: Event): void {
    const e = event as PointerEvent;
    if (!isOwn(e)) return;
    if (e.pointerType !== "mouse") {
      // a real finger or a pen: this steps aside. One that only hovers ends nothing.
      mouse = swallow = false;
      spot.hide();
      if (e.type !== "pointerdown") return;
      stopFling?.();
      cancel(true);
      return;
    }
    mouse = true;
    if (e.type === "pointerdown") {
      spot.at(e);
      if (press) cancel(true);
      begin(e);
      return;
    }
    if (e.type === "pointermove") {
      spot.at(e);
      if (!e.buttons) native = dropped = false;
    }
    if (native) return;
    stop(e);
    const p = press;
    if (!p && dropped && e.type === "pointerup") {
      dropped = false;
      swallowClick();
    }
    // out of the page, with nothing pressed
    if (!p && e.type === "pointerout" && !e.relatedTarget) spot.hide();
    if (!p || e.pointerId !== p.last.pointerId) return;
    if (e.type === "pointermove") {
      // let go where this page could not see it
      if (e.buttons & 1) return move(p, e);
      cancel(true);
      dropped = false;
    } else if (e.type === "pointerup") end(p, e);
    else if (e.type === "pointercancel") cancel(true);
  }

  function onMouse(event: Event): void {
    const e = event as MouseEvent;
    if (!isOwn(e) || !mouse) return;
    // a press that no pointer event told of (some tools make such): it is the browser's
    if (e.type === "mousedown" && !claimed && !press) native = true;
    if (e.type === "mousedown") claimed = false;
    if (native) {
      if (e.type === "mouseup" && !(e.buttons & 1)) native = false;
      return;
    }
    stop(e);
    if (e.type !== "mousedown") return;
    if (e.button !== 0) return cancel(false);
    // no text selected, nothing dragged out of the page; a tap gives the focus itself
    e.preventDefault();
    if (press) press.detail = e.detail;
  }

  const options = { capture: true, signal: off.signal };
  for (const type of POINTER_EVENTS) view.addEventListener(type, onPointer, options);
  for (const type of MOUSE_EVENTS) view.addEventListener(type, onMouse, options);
  view.addEventListener(
    "click",
    (e) => {
      // The mouse's only: a click from the keyboard has no count, and one of a finger, a pen or an accessibility tool
      // says so in its pointer type. (Where a click has none, the mouse was the last to be used.)
      const by = (e as Partial<PointerEvent>).pointerType ?? "mouse";
      if (!swallow || !mouse || by !== "mouse" || !isOwn(e) || e.detail === 0) return;
      swallow = false;
      e.preventDefault();
      stop(e);
    },
    options,
  );
  view.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Escape" || !isOwn(e) || !press || press.phase === "spent") return;
      // it ends the gesture, and does nothing else
      e.preventDefault();
      stop(e);
      cancel(false);
    },
    options,
  );
  view.addEventListener("wheel", () => void stopFling?.(), { ...options, passive: true });
  view.addEventListener(
    "blur",
    (e) => {
      if (e.target !== view) return;
      cancel(true);
      native = false;
    },
    options,
  );
  view.addEventListener("pagehide", detach, { signal: off.signal });

  function detach(): void {
    if (off.signal.aborted) return;
    off.abort();
    // the frame shows another origin's page by now: this one went with its window
    if (!reach(win)) return;
    stopFling?.();
    cancel(true);
    spot.remove();
  }
  return {
    rest() {
      if (off.signal.aborted || !reach(win)) return;
      stopFling?.();
      cancel(true);
      spot.hide(true);
    },
    detach,
  };
}

// ── reading the page ──

const SCROLLS = /^(auto|scroll|overlay)$/;

/** How far an element scrolls. Right-to-left text starts at 0 and goes to minus. */
function rangeOf(el: Element, view: Realm): Record<Axis, { at: number; min: number; max: number }> {
  const w = Math.max(0, el.scrollWidth - el.clientWidth);
  const h = Math.max(0, el.scrollHeight - el.clientHeight);
  const rtl = view.getComputedStyle(el).direction === "rtl";
  return { x: { at: el.scrollLeft, min: rtl ? -w : 0, max: rtl ? 0 : w }, y: { at: el.scrollTop, min: 0, max: h } };
}

/** The pressed element and everything around it, then the page as the last scroller. */
function layersOf(path: readonly Element[], view: Realm): Layer<Element>[] {
  const doc = view.document;
  const page = doc.scrollingElement ?? doc.documentElement;
  const nowhere = { x: false, y: false };
  const layers = path.map((el): Layer<Element> => {
    const s = view.getComputedStyle(el);
    const root = el === doc.documentElement || el === doc.body;
    return {
      target: el,
      touchAction: s.touchAction ?? "",
      exempt: s.display === "inline" && !el.matches("canvas, img, svg, video, iframe, object, embed"),
      // the page's own scrolling is the last layer's
      scrolls: root ? nowhere : { x: SCROLLS.test(s.overflowX), y: SCROLLS.test(s.overflowY) },
      range: rangeOf(el, view),
      contains: { x: !root && isContained(s.overscrollBehaviorX), y: !root && isContained(s.overscrollBehaviorY) },
    };
  });
  const root = view.getComputedStyle(doc.documentElement);
  // the root's overflow is the page's, or the body's where the root has none
  const own = root.overflowX === "visible" && root.overflowY === "visible" && doc.body ? view.getComputedStyle(doc.body) : root;
  const open = (overflow: string) => overflow !== "hidden" && overflow !== "clip";
  layers.push({ target: page, touchAction: "auto", scrolls: { x: open(own.overflowX), y: open(own.overflowY) }, range: rangeOf(page, view), contains: nowhere });
  return layers;
}
const isContained = (v: string | undefined) => v === "contain" || v === "none";

/** The press is on an element's own scrollbar, which stands at the left where the text runs from right to left. */
function onScrollbar(el: Element, e: PointerEvent, view: Realm): boolean {
  if (!(el instanceof view.HTMLElement)) return false;
  // the page's own scrollbars lie beside its root, not in it; the root's client size is the view without them
  if (el === view.document.documentElement) return el.clientWidth > 0 && el.clientHeight > 0 && (e.clientX >= el.clientWidth || e.clientY >= el.clientHeight);
  if (!el.offsetWidth || !el.offsetHeight || !el.clientWidth || !el.clientHeight) return false;
  const box = el.getBoundingClientRect();
  const s = view.getComputedStyle(el);
  const px = (v: string) => parseFloat(v) || 0;
  // from the inner edge of the content; `clientLeft` is the border and a scrollbar at the left
  const x = (e.clientX - box.left) * (el.offsetWidth / box.width) - el.clientLeft;
  const y = (e.clientY - box.top) * (el.offsetHeight / box.height) - el.clientTop;
  const atLeft = el.clientLeft - px(s.borderLeftWidth);
  const atRight = el.offsetWidth - px(s.borderRightWidth) - el.clientLeft - el.clientWidth;
  const below = el.offsetHeight - px(s.borderBottomWidth) - el.clientTop - el.clientHeight;
  return (atLeft > 1 && x < 0 && x >= -atLeft) || (atRight > 1 && x >= el.clientWidth) || (below > 1 && y >= el.clientHeight);
}

/** The focus after a tap: the nearest element around the press that takes it, else none, as after a mouse press. */
function focusAt(path: readonly Element[], doc: Document, view: Realm): void {
  for (const el of path) {
    if (!(el instanceof view.HTMLElement || el instanceof view.SVGElement)) continue;
    if (el.matches(":disabled")) return;
    if (el === doc.body || el === doc.documentElement) break;
    if (el.tabIndex >= 0 || el.hasAttribute("tabindex")) return el.focus({ preventScroll: true });
  }
  const active = doc.activeElement;
  if (active instanceof view.HTMLElement && active !== doc.body) active.blur();
}

// ── the pointer ──

/** On the page's root while the spot stands in for the arrow. */
const HIDES = "data-pp-finger";

/** The soft round spot in place of the arrow, 28 px, with a small core at the very point that draws. */
function createSpot(doc: Document) {
  const style = doc.createElement("style");
  style.textContent = `html[${HIDES}],html[${HIDES}] *{cursor:none!important}
.pp-finger[hidden]{display:none!important}
.pp-finger,.pp-finger *{position:fixed;left:0;top:0;margin:0;padding:0;box-sizing:border-box;pointer-events:none!important}
.pp-finger{z-index:2147483647;width:0;height:0;opacity:0;transition:opacity .16s ease}
.pp-finger[data-on]{opacity:1}
.pp-finger i{position:absolute;left:-14px;top:-14px;width:28px;height:28px;border-radius:50%;background:rgba(128,118,140,.22);border:1.5px solid rgba(255,255,255,.8);box-shadow:0 0 0 1px rgba(20,10,30,.28),0 2px 8px rgba(20,10,30,.2);transition:scale .16s ease,background-color .16s ease,box-shadow .16s ease}
.pp-finger b{position:absolute;left:-2px;top:-2px;width:4px;height:4px;border-radius:50%;background:rgba(20,10,30,.75);box-shadow:0 0 0 1px rgba(255,255,255,.8)}
.pp-finger[data-down] i{scale:.8;background:rgba(128,118,140,.34);box-shadow:0 0 0 1.5px rgba(20,10,30,.5),0 1px 4px rgba(20,10,30,.25)}
@media (prefers-reduced-motion:reduce){.pp-finger,.pp-finger i{transition:none}}`;
  const spot = doc.createElement("div");
  spot.className = "pp-finger";
  spot.setAttribute("aria-hidden", "true");
  spot.append(doc.createElement("i"), doc.createElement("b"));
  (doc.head ?? doc.documentElement).append(style);
  doc.documentElement.append(spot);
  const view = doc.defaultView as Realm;
  /** The spot, or the page's own pointer: never both, never neither. */
  const show = (on: boolean) => {
    spot.toggleAttribute("data-on", on);
    doc.documentElement.toggleAttribute(HIDES, on);
  };
  return {
    at(e: PointerEvent): void {
      const over = e.composedPath()[0];
      const field = over instanceof view.Element && !!over.closest(TEXT_FIELDS);
      const inside = e.clientX >= 0 && e.clientY >= 0 && e.clientX < view.innerWidth && e.clientY < view.innerHeight;
      spot.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      spot.hidden = false;
      show(inside && !field);
    },
    press: (down: boolean) => void spot.toggleAttribute("data-down", down),
    /** Fades out, or goes at once. */
    hide(now = false): void {
      show(false);
      if (now) spot.hidden = true;
    },
    remove(): void {
      show(false);
      style.remove();
      spot.remove();
    },
  };
}
