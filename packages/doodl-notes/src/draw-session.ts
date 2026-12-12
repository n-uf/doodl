/**
 * The draw session: one viewport-fixed canvas with a core instance that lives
 * only while someone is adding notes. The overlay creates it when a drawing tool (or Select) starts. The core is given
 * no keyboard (undo, redo and Esc are the overlay's).
 *
 * One note is one mark: an oval, a box or a pen stroke. The stroke that ends is the mark: `onDone` is called at
 * once, and the comment box opens; the overlay then `show`s the mark selected, and the core's own selection-adjusting
 * tools (`selectionAdjustingTools`) let it be moved and resized before the note is added, with the drawing tool still on
 * (`onEdit` says how it changed, `setOffMark` says what a press that is not on the mark does: start the next one, go to the
 * page, or nothing). The Select tool does the same for the marks of the notes already there. The tool
 * and the colour are the dock's: the overlay passes them in and changes them with `setTool` and `setColor`, and keeps
 * them for the next note.
 *
 * Marks are kept in viewport px. The three rules for a page that scrolls:
 *
 * 1. During a stroke the wheel does not scroll: the canvas's non-passive
 *    `wheel` listener cancels it. Between strokes the same listener forwards
 *    the wheel to the innermost scroller under the pointer that can still
 *    scroll that way (`scrollBy`, and `preventDefault`); with none, the page
 *    scrolls as it does without the overlay. (The canvas covers the page, so
 *    without this a panel with its own scrollbar could not be scrolled.)
 * 2. If the page scrolled anyway (keys, momentum, a script), the stroke is
 *    cancelled on mouse-up with a short line. A stroke never mixes frames.
 * 3. Between strokes, the marks follow the page: on scroll, at most once a
 *    frame, every mark is shifted by the scroll delta, so it stays over its
 *    content and converts exactly on commit. The shift goes through
 *    `setShapes`, with `boundsPolicy: "allow"` (marks that scrolled off screen
 *    must not be pulled back to the edge) and `clearHistory()` after each
 *    shift (undo snapshots are absolute, so they would "unshift" the marks).
 *    So undo works within one scroll position: a stated v1 limit.
 *    Per scroller: a mark records the innermost scroller that holds its
 *    centre when its stroke ends, and is shifted by that scroller's scroll
 *    too (the one capturing `scroll` listener on the window sees every
 *    scroller's scroll, for as long as the session lives).
 */

import {
  DEFAULT_HIT_TOLERANCE as MARK_HIT_TOLERANCE,
  HANDLE_HIT_TOLERANCE,
  createDoodl,
  getCombinedBounds,
  getHandleCursor,
  getShapeBounds,
  hitTestHandle,
  isPointInShape,
  transformShape,
} from "@n-uf/doodl";
import type { DrawShape, DrawTool, Doodl, ShapeStyle } from "@n-uf/doodl";
import { el } from "./dom";
import { DRAG_THRESHOLD } from "./drag";
import { DEFAULT_COLOR } from "./palette";
import { scrollersAt, scrolls } from "./scroll";

export const STROKE_CANCELLED = "Stroke cancelled: the page scrolled";

/** A plain outline: marks must not hide the page content they point at. */
export const MARK_STYLE: ShapeStyle = {
  fill: "none",
  stroke: DEFAULT_COLOR,
  strokeWidth: 3,
  strokeOpacity: 1,
  blendMode: "normal",
};

export interface DrawSessionOptions {
  doc: Document;
  /** Where the canvas goes: the overlay's shadow root. The tools and colours are the dock's. */
  root: ShadowRoot;
  /** The tool and the colour to start with (default: the pen, red). */
  tool?: DrawTool;
  color?: string;
  /** A mark was drawn: the note is made. */
  onDone(): void;
  /** A short line for the person ("Stroke cancelled: the page scrolled"). */
  onMessage(text: string): void;
  /**
   * While marks are shown for editing (`show`, the select tool): the marks were moved or resized, as all the marks
   * now (viewport px, with the ids they were shown with), and as they were when the press began. `move` while the
   * pointer is down, `end` once it is released (only when something changed).
   */
  onEdit?(shapes: DrawShape[], phase: "move" | "end", before: DrawShape[]): void;
  /** The selection changed (the ids the marks were shown with). */
  onSelect?(ids: string[]): void;
  /**
   * A press that is on none of the marks and none of their handles, while marks are shown for editing and the page does not
   * take the press (`next` or `none`). The note's box is closed (the overlay does it, and the note stays: true). With
   * `next` the same press then draws the next mark with the drawing tool of the session, and a press that is let go
   * without a real drag (`DRAG_THRESHOLD`) makes no mark. False: nothing was closed, and the press is as it would be
   * without this.
   */
  onOutside?(): boolean;
  /**
   * Is a mark that is in hand (selected, with its frame) grabbed anywhere inside its frame, not only on its line? True for
   * an opened note at rest, with Select, and with Box or Oval; false with Pen or Highlight, which always draw. Asked at each press.
   * (The core's select tool takes a press that is off the line for a click on empty page, so the session moves the marks itself then.)
   */
  frameGrab?(): boolean;
  /**
   * The marks as they are on the page now, asked after the page scrolled or the window was resized, so the marks shown
   * for editing stay over their content. Undefined leaves them where they are.
   */
  reproject?(): DrawShape[] | undefined;
}

/**
 * The cursor of the canvas with the marks shown for editing: the arrow over empty page (with `next`, the drawing tool's),
 * `move` over a mark or inside the frame of the one in hand, the resize cursor of a handle of the selected mark; while a
 * mark is moved it is `grabbing`, and a resize keeps the handle's. (The pins are above the canvas, with the pointer of
 * their own.) The core writes the canvas's cursor too, over a handle or a selected mark, but never over one that was set
 * since its own: this session writes at every pointer move, before the core reads it, so what stands is this one's, and
 * where the core would write it is the same value.
 */
export const CURSOR_EMPTY = "default";
export const CURSOR_MARK = "move";
export const CURSOR_MOVING = "grabbing";

/**
 * What a press that is on none of the shown marks and none of their handles does, while the marks are shown for editing:
 * - `none` (the default): nothing; the canvas takes it (a click on empty page changes nothing);
 * - `next` (a note being written, with a drawing tool): it starts the next mark, after `onOutside` (a press that does not
 *   drag makes no mark);
 * - `page` (a note being written, with Highlight): the canvas lets it through to the page.
 */
export type OffMark = "none" | "next" | "page";

export interface DrawSession {
  readonly canvas: HTMLCanvasElement;
  /** The core's tool, also while marks are shown: a drawing tool adjusts them (a press on their handles or line), and draws elsewhere. */
  setTool(tool: DrawTool): void;
  /** The colour of the marks drawn from now on. */
  setColor(color: string): void;
  /**
   * Show these marks (viewport px, any ids) for editing and select `selected`: the core moves and resizes them (with
   * Select, or a drawing tool that adjusts the selection). They replace what the session held, and from here the page's
   * scrolling is followed with `reproject`.
   * `onSelect` is told the selection once, unless `notify` is false (the same marks shown again, in a new place).
   */
  show(shapes: DrawShape[], selected?: string[], notify?: boolean): void;
  /**
   * What a press off the marks does (see `OffMark`); moving and resizing the marks go on as they are. `next` is for one
   * press: it is `none` again once that press has started the next mark.
   */
  setOffMark(mode: OffMark): void;
  /**
   * Esc during a move or a resize: the marks go back to what they were when the press began, the selection is kept, and
   * the release that follows changes nothing. False when no press is under way.
   */
  cancelGesture(): boolean;
  /** A press on a mark is under way (a move or a resize). */
  gesturing(): boolean;
  /** A mark is being drawn (a stroke is under way, the pointer is down). */
  drawing(): boolean;
  /** The ids selected. */
  selection(): string[];
  /** Nothing selected. */
  deselect(): void;
  /** The marks in viewport px, after any pending scroll shift is applied. */
  shapes(): DrawShape[];
  /** The canvas's logical size: the viewport. */
  size(): { width: number; height: number };
  /** Say a short line in the dock. */
  message(text: string): void;
  destroy(): void;
}

function viewportSize(doc: Document): { width: number; height: number } {
  const root = doc.documentElement;
  const win = doc.defaultView as Window;
  return { width: root.clientWidth || win.innerWidth, height: root.clientHeight || win.innerHeight };
}

export function startDrawSession(options: DrawSessionOptions): DrawSession {
  const { doc, root } = options;
  const win = doc.defaultView as Window;

  const { width, height } = viewportSize(doc);
  const canvas = el<HTMLCanvasElement>(doc, "canvas", { className: "draw", width, height });
  root.append(canvas);

  const doodl: Doodl = createDoodl(canvas, {
    initialTool: options.tool ?? "freehand",
    initialStyle: { ...MARK_STYLE, stroke: options.color ?? DEFAULT_COLOR },
    boundsPolicy: "allow",
    // The core reads no key: undo, redo and Esc are the overlay's (one Ctrl+Z, one meaning), and with the shortcuts off
    // nothing listens on the window.
    keyboard: false,
    // Notes is mouse-only for now: its bookkeeping (a stroke becomes a note, an edit is recorded) hears only the mouse, so
    // the core takes no finger or pen, and the page still scrolls under a finger while a note is being added.
    touch: false,
    // One note is one mark, and the mark just drawn stays in hand whichever tool drew it: with Pen, Box or Oval on, a press on
    // its handles or its line resizes or moves it, as Select would, and the tool stays. (Any other press draws the next mark.)
    selectionAdjustingTools: ["freehand", "rect", "ellipse"],
    // The core calls this at a press before it reads the press: what it changes (the tool, the selection, the marks) is
    // what this very press sees. (Defined below; a press comes only after the session has started.)
    onBeforePress: (event) => onMouseDown(event),
  });
  doodl.setDimensions(width, height);
  const message = options.onMessage;
  /** The cursor the core gave the canvas for the drawing tool it is on: what the empty page shows with `next`. */
  let drawCursor = canvas.style.cursor;
  /** What a press off the marks does, see `OffMark`. */
  let offMark: OffMark = "none";
  /** Marks are shown for editing (`show`), until a press off them starts the next mark. */
  let shown = false;
  /** A press off the marks starts the next one. */
  const drawingOn = (): boolean => offMark === "next" && doodl.getTool() !== "select";
  /** The marks shown are edited, not drawn: with Select, or with a drawing tool that adjusts them (`selectionAdjustingTools`). */
  const editing = (): boolean => shown || doodl.getTool() === "select";
  /** Marks are being loaded: the core's selection events that follow are not the person's. */
  let loading = false;
  /** The stroke under way began on the page off the note's box: let go without a real drag, it is a click, and makes no mark. */
  let clickOutside = false;
  /** A press on a mark is under way (a move or a resize): what the marks were when it began. */
  let gesture: { before: DrawShape[]; key: string; cursor: string; from: { x: number; y: number }; reach: number } | null = null;
  const shapesKey = (): string => JSON.stringify(doodl.getAllShapes());
  doodl.on("selectionChange", (ids) => {
    if (!loading) options.onSelect?.(ids);
  });
  doodl.on("shapesChange", () => {
    // (Under `DRAG_THRESHOLD` px of reach it is still a click: the marks may shift, but nothing follows them yet.)
    if (gesture && !loading && gesture.reach >= DRAG_THRESHOLD) options.onEdit?.(doodl.getAllShapes(), "move", gesture.before);
  });

  // ── Scroll rule 3: marks follow the page between strokes ──
  let strokeActive = false;
  let destroyed = false;
  let frame = 0;

  /**
   * For each mark (by id): the scroller that held its centre when it was drawn (none: it follows the page alone),
   * and the scroll it is expressed in: the page's and the scroller's together.
   */
  const held = new Map<string, { scroller?: Element; x: number; y: number }>();
  const scrollOf = (own: { scroller?: Element }): [number, number] => [
    win.scrollX + (own.scroller?.scrollLeft ?? 0),
    win.scrollY + (own.scroller?.scrollTop ?? 0),
  ];

  const syncToScroll = (): void => {
    let moved = false;
    const shapes = doodl.getAllShapes().map((shape) => {
      const own = held.get(shape.id);
      if (!own) return shape;
      const [x, y] = scrollOf(own);
      const delta = { x: own.x - x, y: own.y - y };
      [own.x, own.y] = [x, y];
      if (delta.x === 0 && delta.y === 0) return shape;
      moved = true;
      return transformShape(shape, delta);
    });
    if (moved) {
      doodl.setShapes(shapes);
      doodl.clearHistory();
    }
  };

  /** Give each new mark its scroller. */
  const hold = (): void => {
    for (const shape of doodl.getAllShapes()) {
      if (held.has(shape.id)) continue;
      const box = getShapeBounds(shape);
      const scroller = scrollersAt(doc, root.host, box.x + box.width / 2, box.y + box.height / 2)[0];
      const own = { scroller, x: 0, y: 0 };
      [own.x, own.y] = scrollOf(own);
      held.set(shape.id, own);
    }
  };

  /** Marks shown for editing: put them where the page has them now (after a scroll or a resize), keeping the selection. */
  const reproject = (): void => {
    if (gesture || destroyed) return;
    const next = options.reproject?.();
    if (!next || JSON.stringify(next) === shapesKey()) return;
    const selected = doodl.getSelectedIds();
    loading = true;
    doodl.setShapes(next);
    doodl.select(selected.filter((id) => next.some((shape) => shape.id === id)));
    loading = false;
  };

  const onScroll = (): void => {
    if (strokeActive || frame) return;
    frame = win.requestAnimationFrame(() => {
      frame = 0;
      if (editing()) {
        reproject();
        // (The marks moved under a pointer that did not: what the canvas takes is read again.)
        route();
      } else if (!strokeActive) syncToScroll();
    });
  };
  // Capturing: the scroll of an element does not bubble, but a capturing listener on the window sees it (and the
  // page's own), so one listener serves the page and every scroller a mark was drawn in, for the session's life.
  win.addEventListener("scroll", onScroll, { capture: true, passive: true });

  // ── Scroll rules 1 and 2: strokes ──
  let stroke: { scroll: { x: number; y: number }; before: DrawShape[] } | null = null;

  // Non-passive, for as long as the session lives: it cancels the wheel during a stroke, and forwards it otherwise.
  const onWheel = (event: WheelEvent): void => {
    if (strokeActive) return event.preventDefault();
    if (event.ctrlKey) return; // a zoom or a pinch
    const unit = event.deltaMode ? 16 : 1; // lines (or pages: near enough) or pixels
    // The innermost scroller that moves takes the wheel; when none can (all at their end), the page scrolls. An axis
    // that is `hidden` is not scrolled by a wheel (0), so a carousel does not take a vertical wheel.
    for (const scroller of scrollersAt(doc, root.host, event.clientX, event.clientY)) {
      const { overflowX, overflowY } = win.getComputedStyle(scroller);
      const [x, y] = [scroller.scrollLeft, scroller.scrollTop];
      // `instant`: a scroller with `scroll-behavior: smooth` moves at once, so what happened can be told here.
      scroller.scrollBy({
        left: scrolls(overflowX) ? event.deltaX * unit : 0,
        top: scrolls(overflowY) ? event.deltaY * unit : 0,
        behavior: "instant",
      });
      if (scroller.scrollLeft !== x || scroller.scrollTop !== y) return event.preventDefault();
    }
  };
  canvas.addEventListener("wheel", onWheel, { passive: false });

  const finishStroke = (): void => {
    const started = stroke;
    stroke = null;
    const click = clickOutside;
    clickOutside = false;
    win.removeEventListener("mouseup", onMouseUp);
    if (!started) return;
    if (destroyed) return;
    if (win.scrollX !== started.scroll.x || win.scrollY !== started.scroll.y) {
      // Marks are still in the frame they had when the stroke began.
      doodl.setShapes(started.before);
      doodl.clearHistory();
      message(STROKE_CANCELLED);
    }
    strokeActive = false;
    syncToScroll();
    hold();
    const size = (shape: DrawShape): number => Math.max(getShapeBounds(shape).width, getShapeBounds(shape).height);
    if (click && doodl.getAllShapes().every((shape) => size(shape) < DRAG_THRESHOLD)) {
      // A click off the note's box only closed it (a pen's dot, or a box or an oval of no size, is no mark).
      doodl.setShapes([]);
      return;
    }
    // One note is one mark: the stroke that ended is it. This runs inside the mouse-up itself, after the core's own
    // listener (it is on the window too, registered before this one, in the same phase) has finished the stroke, so the
    // comment box is open, with the focus, before any key typed after the mouse-up is dispatched: none is lost. (`onMouseUp`
    // is added by `onMouseDownLate`, after the core's own, so it is the second on the window.)
    if (doodl.getAllShapes().length > 0) options.onDone();
  };
  /** The press on a mark is over: the marks as they are now, if the press changed them. */
  const finishGesture = (): void => {
    const started = gesture;
    gesture = null;
    endFrameDrag();
    win.removeEventListener("mouseup", onMouseUp);
    win.removeEventListener("mousemove", onGestureMove, true);
    if (!started || destroyed) return;
    if (shapesKey() !== started.key && started.reach >= DRAG_THRESHOLD) options.onEdit?.(doodl.getAllShapes(), "end", started.before);
    else {
      // A slip of the hand (under 4 px) is a click, not a move or a resize: the marks go back, nothing is recorded; and the
      // page may have scrolled under the press (the marks are where the page has them now).
      if (shapesKey() !== started.key) putBack(started.before);
      if (editing()) reproject();
    }
    if (pendingTool) useTool(pendingTool);
    setCursor();
    route();
  };
  /** The tool picked during a press on a mark, for when it is over (see `setTool`). */
  let pendingTool: DrawTool | undefined;
  const useTool = (tool: DrawTool): void => {
    pendingTool = undefined;
    const was = doodl.getTool();
    doodl.setTool(tool);
    // (Read only when the tool changed: the canvas may show a cursor of this session's own, a `move` or a handle's.)
    if (tool !== "select" && tool !== was) drawCursor = canvas.style.cursor;
  };
  /** Show these marks again, the same ones selected (they are what a press or a move started from). */
  const putBack = (marks: DrawShape[]): void => {
    const picked = doodl.getSelectedIds();
    loading = true;
    doodl.setShapes(marks);
    doodl.select(picked.filter((id) => marks.some((shape) => shape.id === id)));
    loading = false;
  };
  function onMouseUp(): void {
    if (gesture) finishGesture();
    else finishStroke();
  }

  /** The handle of the selected mark at this point (within the reach the core's select tool has), if any. */
  const handleAt = (at: { x: number; y: number }, tolerance = HANDLE_HIT_TOLERANCE): ReturnType<typeof hitTestHandle> => {
    const picked = doodl.getSelectedIds();
    const chosen = picked.length > 0 ? getCombinedBounds(doodl.getAllShapes().filter((shape) => picked.includes(shape.id))) : null;
    return chosen ? hitTestHandle(at, chosen, tolerance) : null;
  };
  /** The cursor a press at `at` would have: see `CURSOR_*`; with `next` the empty page has the drawing tool's. */
  const cursorAt = (at: { x: number; y: number }): string => {
    const handle = handleAt(at);
    if (handle) return getHandleCursor(handle);
    if (doodl.getAllShapes().some((shape) => isPointInShape(at, shape)) || inFrame(at)) return CURSOR_MARK;
    return drawingOn() ? drawCursor : CURSOR_EMPTY;
  };
  /** Is the point inside the frame of the selected marks (their combined box), where the marks in hand are grabbed (see `frameGrab`)? */
  const inFrame = (at: { x: number; y: number }): boolean => {
    if (!editing() || !options.frameGrab?.()) return false;
    const picked = doodl.getSelectedIds();
    const frame = picked.length > 0 ? getCombinedBounds(doodl.getAllShapes().filter((shape) => picked.includes(shape.id))) : null;
    return frame !== null && at.x >= frame.x && at.x <= frame.x + frame.width && at.y >= frame.y && at.y <= frame.y + frame.height;
  };
  /** Is the press at `at` on the selected mark's handles or on a mark's stroke, or inside the frame of the mark in hand? Within the reach the core's select tool has. */
  const onMark = (at: { x: number; y: number }): boolean =>
    handleAt(at) !== null || doodl.getAllShapes().some((shape) => isPointInShape(at, shape, MARK_HIT_TOLERANCE)) || inFrame(at);
  /** A press inside the frame of the mark in hand, off its line and its handles: the one press the core cannot move (see `frameGrab`). */
  const frameGrabbed = (at: { x: number; y: number }): boolean =>
    inFrame(at) && handleAt(at) === null && !doodl.getAllShapes().some((shape) => isPointInShape(at, shape, MARK_HIT_TOLERANCE));

  /**
   * A press on a mark that is not in hand, where the handles it will have once it is would be (a corner, the middle of a side):
   * the mark it is on. The press takes it in hand and moves it, as everywhere else on its line (the handles work from the next
   * press on, when they are drawn); the core would take it in hand and then find a handle under the pointer that was not
   * there before the press, and resize.
   */
  const freshGrab = (at: { x: number; y: number }, shift: boolean): DrawShape | undefined => {
    if (shift || !editing() || handleAt(at) !== null) return undefined;
    const hit = doodl.getAllShapes().reverse().find((shape) => isPointInShape(at, shape));
    if (!hit || doodl.getSelectedIds().includes(hit.id)) return undefined;
    const bounds = getCombinedBounds([hit]);
    return bounds && hitTestHandle(at, bounds, HANDLE_HIT_TOLERANCE) !== null ? hit : undefined;
  };

  /** A move of the mark in hand by a press inside its frame is under way: where it began, and the marks as they were. */
  let frameDrag: { x: number; y: number; ids: string[]; before: DrawShape[] } | null = null;
  /** Every move while a press on a mark is down (capture, before the core): how far the pointer got, and a release nobody saw. */
  const onGestureMove = (event: MouseEvent): void => {
    if (!gesture || destroyed) return;
    if (event.buttons === 0) {
      // The button is up, and its release never came (it was let go outside the window, say): it is replayed, for the core's
      // drag and for the session's own, which end with it.
      win.dispatchEvent(new MouseEvent("mouseup", { clientX: event.clientX, clientY: event.clientY, button: 0 }));
      return;
    }
    gesture.reach = Math.max(gesture.reach, Math.hypot(event.clientX - gesture.from.x, event.clientY - gesture.from.y));
    if (frameDrag && gesture.reach >= DRAG_THRESHOLD) onFrameMove(event);
  };
  const onFrameMove = (event: MouseEvent): void => {
    if (!frameDrag) return;
    const by = { x: event.clientX - frameDrag.x, y: event.clientY - frameDrag.y };
    const { ids, before } = frameDrag;
    loading = true;
    doodl.setShapes(before.map((shape) => (ids.includes(shape.id) ? transformShape(shape, by) : shape)));
    doodl.select(ids);
    loading = false;
    options.onEdit?.(doodl.getAllShapes(), "move", before);
  };
  const endFrameDrag = (): void => {
    frameDrag = null;
  };
  /** The press that starts it (capture, on the canvas: before the core sees it, which would read it as a click on empty page). */
  const onFrameDown = (event: MouseEvent): void => {
    if (event.button !== 0 || strokeActive || gesture || frameDrag || destroyed) return;
    if (editing()) reproject();
    last = { x: event.clientX, y: event.clientY };
    // With `page` the canvas takes only the presses on the marks. One that comes anyway (the page scrolled the mark away in the very
    // frame of the press, so what the canvas takes was not yet read again) is not the core's: the tool it is still on, Pen say, would
    // draw a line that is saved nowhere.
    if (offMark === "page" && shown && !onMark(last)) {
      event.stopImmediatePropagation();
      route();
      return;
    }
    // A Shift press on a mark toggles it in or out of the selection, as with Select. (A drawing tool that adjusts the selection
    // never toggles it: the core's rule. The mark in hand with Pen, Box or Oval keeps the Select behaviour, so the press is ours.)
    const toggled = event.shiftKey && editing() && doodl.getTool() !== "select" && handleAt(last) === null && doodl.getAllShapes().reverse().find((shape) => isPointInShape(last, shape));
    if (toggled) {
      const picked = doodl.getSelectedIds();
      doodl.select(picked.includes(toggled.id) ? picked.filter((id) => id !== toggled.id) : [...picked, toggled.id]);
      event.stopImmediatePropagation();
      event.preventDefault();
      return;
    }
    const fresh = freshGrab(last, event.shiftKey);
    if (fresh) doodl.select([fresh.id]);
    else if (!frameGrabbed(last)) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    const before = doodl.getAllShapes();
    frameDrag = { x: last.x, y: last.y, ids: doodl.getSelectedIds(), before };
    gesture = { before, key: shapesKey(), cursor: CURSOR_MOVING, from: last, reach: 0 };
    setCursor();
    win.addEventListener("mousemove", onGestureMove, true);
    win.addEventListener("mouseup", onMouseUp);
  };
  canvas.addEventListener("mousedown", onFrameDown, true);
  /** Where the pointer was last seen (for the cursor after a press ends). */
  let last = { x: -1, y: -1 };
  const setCursor = (): void => {
    if (!editing()) return;
    canvas.style.cursor = gesture?.cursor ?? cursorAt(last);
  };

  /** The core's press hook (`onBeforePress`): a primary press on the canvas, before the core reads it. */
  function onMouseDown(event: MouseEvent): void {
    if (event.button !== 0 || strokeActive || gesture) return;
    // (The marks are where the page has them now, even if the page scrolled this very frame.)
    if (editing()) reproject();
    last = { x: event.clientX, y: event.clientY };
    if ((drawingOn() || (offMark === "none" && editing())) && (!editing() || !onMark(last))) {
      // The note's box closes (the overlay does it, or says it did not). With `next`, this very press draws the next
      // mark: the marks shown go before the core reads the press (this is its press hook), so it finds nothing to adjust,
      // and what follows is the start of any stroke.
      const saved = options.onOutside?.() === true;
      if (destroyed) return;
      if (saved && drawingOn()) {
        clickOutside = true;
        offMark = "none";
        if (editing()) {
          held.clear();
          shown = false;
          loading = true;
          doodl.setShapes([]);
          loading = false;
        }
      }
    }
    if (editing()) {
      // Selecting, moving and resizing are the core's. The press does not take the focus (a comment being typed keeps
      // its caret).
      event.preventDefault();
      // A press on a mark that is not selected selects it and, if the pointer then moves, drags it (the core selects on
      // the press and drags only from the next one).
      const handle = handleAt(last);
      const hit = doodl.getAllShapes().reverse().find((shape) => isPointInShape(last, shape));
      if (!event.shiftKey && !handle && hit && !doodl.getSelectedIds().includes(hit.id)) doodl.select([hit.id]);
      // A move is `grabbing`; a resize keeps the cursor of its handle.
      gesture = { before: doodl.getAllShapes(), key: shapesKey(), cursor: handle ? getHandleCursor(handle) : hit ? CURSOR_MOVING : CURSOR_EMPTY, from: last, reach: 0 };
      win.addEventListener("mousemove", onGestureMove, true);
      setCursor();
      return;
    }
    // A mark that could not be made a note (nothing of it inside the window) does not stay to join the next one.
    if (doodl.getAllShapes().length > 0) doodl.setShapes([]);
    syncToScroll();
    strokeActive = true;
    stroke = { scroll: { x: win.scrollX, y: win.scrollY }, before: doodl.getAllShapes() };
  }
  // The core puts its own mouse-up listener on the window while it handles the mouse-down (a bubble listener on the
  // canvas, after the press hook). This is another one on the canvas, made after the core's, so it runs after it: the
  // listener it adds here is behind the core's on the window, and runs second when the button is released. The stroke
  // is finished by then.
  const onMouseDownLate = (): void => {
    if (strokeActive || gesture) win.addEventListener("mouseup", onMouseUp);
  };
  canvas.addEventListener("mousedown", onMouseDownLate);

  /** A button is down (a press that began on the page, with `page`, is a text selection going on: what takes it is not changed until it ends). */
  let down = false;
  /** With `page`: the canvas takes only the presses on the marks and their handles, and the rest go to the page. */
  const route = (): void => {
    if (down) return;
    canvas.style.pointerEvents = offMark === "page" && editing() && !gesture && !onMark(last) ? "none" : "";
  };
  // The pointer, while the marks are shown for editing: the cursor of what it is over, and what the canvas takes.
  const onMove = (event: MouseEvent): void => {
    last = { x: event.clientX, y: event.clientY };
    down = event.buttons !== 0;
    if (!editing() || gesture) return;
    route();
    setCursor();
  };
  win.addEventListener("mousemove", onMove, { capture: true, passive: true });
  const onPress = (event: MouseEvent): void => {
    down = event.buttons !== 0;
  };
  // The release: a selection that ended over a mark must not leave the canvas on it, and the mark under a pointer that stays is
  // the canvas's again at once.
  const onRelease = (event: MouseEvent): void => {
    last = { x: event.clientX, y: event.clientY };
    down = false;
    if (editing()) route();
  };
  win.addEventListener("mousedown", onPress, { capture: true, passive: true });
  win.addEventListener("mouseup", onRelease, { capture: true, passive: true });

  const onResize = (): void => {
    const next = viewportSize(doc);
    doodl.setDimensions(next.width, next.height);
    // The page may have reflowed: the marks shown for editing follow their content (the notes layer places first).
    if (editing()) onScroll();
  };
  win.addEventListener("resize", onResize, { passive: true });

  return {
    canvas,
    setTool(tool) {
      // A tool picked in the middle of a press on a mark (a key, the hold) waits for its end: the core's tool really changes, and
      // that would throw the move or the resize away.
      if (gesture) pendingTool = tool;
      else (useTool(tool), setCursor());
    },
    setColor: (color) => doodl.setStyle({ stroke: color }),
    show(shapes, selected = [], notify = true) {
      held.clear();
      shown = true;
      loading = true;
      doodl.setShapes(shapes);
      const ids = selected.filter((id) => shapes.some((shape) => shape.id === id));
      if (ids.length) doodl.select(ids);
      loading = false;
      // (The pointer says what it is over.)
      setCursor();
      // One event for the selection, the final one (not the empty one that loading the marks makes first).
      if (notify) options.onSelect?.(ids);
    },
    gesturing: () => gesture !== null && !destroyed,
    drawing: () => strokeActive && !destroyed,
    cancelGesture() {
      if (!gesture || destroyed) return false;
      gesture = null;
      win.removeEventListener("mouseup", onMouseUp);
      win.removeEventListener("mousemove", onGestureMove, true);
      if (frameDrag) {
        // A move the session made itself (a press inside the frame): the marks are put back by hand.
        const { ids, before } = frameDrag;
        endFrameDrag();
        loading = true;
        doodl.setShapes(before);
        doodl.select(ids);
        loading = false;
      } else {
        // The core puts every shape the press touched back (and lets go of the pointer) when its tool changes; the
        // selection stays. (It has no call for this: the tool goes to another and comes back.)
        const now = doodl.getTool();
        doodl.setTool(now === "select" ? "freehand" : "select");
        doodl.setTool(now);
      }
      if (pendingTool) useTool(pendingTool);
      // (The page may have scrolled under the drag: the marks are where the page has them now.)
      if (editing()) reproject();
      setCursor();
      return true;
    },
    setOffMark(mode) {
      offMark = mode;
      route();
      setCursor();
    },
    selection: () => doodl.getSelectedIds(),
    deselect: () => doodl.deselectAll(),
    shapes() {
      syncToScroll();
      return doodl.getShapes();
    },
    size: () => doodl.getDimensions(),
    message,
    destroy() {
      destroyed = true;
      if (frame) win.cancelAnimationFrame(frame);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("mousedown", onMouseDownLate);
      canvas.removeEventListener("mousedown", onFrameDown, true);
      win.removeEventListener("mousemove", onGestureMove, true);
      win.removeEventListener("mouseup", onMouseUp);
      win.removeEventListener("scroll", onScroll, true);
      win.removeEventListener("mousemove", onMove, true);
      win.removeEventListener("mousedown", onPress, true);
      win.removeEventListener("mouseup", onRelease, true);
      win.removeEventListener("resize", onResize);
      doodl.destroy();
      canvas.remove();
    },
  };
}
