/**
 * The draw session: one viewport-fixed canvas with a document and a view of the core that live
 * only while someone is adding notes. The overlay creates it when a drawing tool (or Select) starts. The core is given
 * no keyboard and no history (undo, redo and Esc are the overlay's).
 *
 * One note is one mark: an oval, a box or a pen stroke. The stroke that ends is the mark: `onDone` is called at
 * once, and the comment box opens; the overlay then `show`s the mark selected, and the view's selection-adjusting
 * tools (`selectionAdjustingTools`) let it be moved and resized before the note is added, with the drawing tool still on
 * (`onEdit` says how it changed, `setOffMark` says what a press that is not on the mark does: start the next one, go to the
 * page, or nothing). The Select tool does the same for the marks of the notes already there. The tool
 * and the colour are the dock's: the overlay passes them in and changes them with `setTool` and `setColor`, and keeps
 * them for the next note.
 *
 * The core's tools are wrapped here, each in a few lines: the select tool also moves a mark by the inside of its frame and
 * takes a slip of the hand for a click, and every tool says when its gesture begins, goes on and ends. What a gesture's end
 * means for the notes is done right after the view has finished it (`settle`), never in the middle of it.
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
 *    cancelled on release with a short line. A stroke never mixes frames.
 * 3. The marks shown for editing follow the page: on scroll, at most once a frame, they are put where the page has them now
 *    (`reproject`, through the document's silent `reprojectPage`). A move or a resize under way goes on: the mark stays
 *    under the pointer, and the rest of the page's marks move with the page. (The one capturing `scroll` listener on the
 *    window sees the scroll of every scroller, for as long as the session lives.)
 */

import { CURSORS, createDocument, cursorToCss, mountView, selectTool } from "@n-uf/doodl";
import type { Point, ShapeStyle } from "@n-uf/doodl";
import { arrowTool, ellipseTool, freehandTool, lineTool, rectTool } from "@n-uf/doodl/shapes";
import { el } from "./dom";
import { DRAG_THRESHOLD, viewportSize } from "./drag";
import { moveMark, schema } from "./marks";
import type { Mark } from "./marks";
import { DEFAULT_COLOR } from "./palette";
import { scrollersAt, scrolls } from "./scroll";
import { shapesBox } from "./shape-geometry";

export const STROKE_CANCELLED = "Stroke cancelled: the page scrolled";

/** A plain outline: marks must not hide the page content they point at. */
export const MARK_STYLE: ShapeStyle = {
  fill: "none",
  stroke: DEFAULT_COLOR,
  strokeWidth: 3,
  strokeOpacity: 1,
  blendMode: "normal",
};

/** The tools a session can have. */
export type SessionTool = "select" | "rect" | "ellipse" | "freehand" | "line" | "arrow";

/** What the person's own gesture looks like now, for those who watch it live. All in viewport px. */
export interface LiveGesture {
  phase: "start" | "move" | "commit" | "cancel";
  /** A mark is being drawn, or marks that are there are moved or resized. */
  kind: "draw" | "transform";
  tool: SessionTool;
  /** The marks as they are at this moment, none while there is nothing to see yet. (With `cancel`: none.) */
  shapes: readonly Mark[];
  point: Point;
}

export interface DrawSessionOptions {
  /** Where the canvas goes: the overlay's shadow root. The tools and colours are the dock's. */
  root: ShadowRoot;
  /** The tool and the colour to start with (default: the pen, red). */
  tool?: SessionTool;
  color?: string;
  /** A mark was drawn: the note is made. */
  onDone(): void;
  /** A short line for the person ("Stroke cancelled: the page scrolled"). */
  onMessage(text: string): void;
  /**
   * While marks are shown for editing (`show`, the select tool): the marks were moved or resized, as all the marks
   * now (viewport px, with the ids they were shown with), and as they are on the page without this gesture. `move` while the
   * pointer is down, `end` once it is released (only when something changed).
   */
  onEdit?(shapes: Mark[], phase: "move" | "end", before: Mark[]): void;
  /** A move or a resize was cancelled: the marks are where they were. */
  onCancel?(): void;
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
   */
  frameGrab?(): boolean;
  /**
   * The marks as they are on the page now, asked after the page scrolled or the window was resized, so the marks shown
   * for editing stay over their content. Undefined leaves them where they are.
   */
  reproject?(): Mark[] | undefined;
  /** The person's gestures, as they go on (an add-on that shows them to others). Without it nothing is worked out. */
  onLive?(gesture: LiveGesture): void;
}

/**
 * The cursor of the canvas with the marks shown for editing: Select's over empty page (with `next`, the drawing tool's, in
 * its colour), `move` over a mark or inside the frame of the one in hand, the resize cursor of a handle of the selected
 * mark; while a mark is moved it is `grabbing`, and a resize keeps the handle's. (The pins are above the canvas, with the
 * pointer of their own.) The tools' cursors are the core's drawings (`CURSORS`). The view writes the canvas's cursor too: this
 * session's is in `--cursor`, which the style sheet puts over it (`.draw`).
 */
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
  setTool(tool: SessionTool): void;
  /** The colour of the marks drawn from now on. */
  setColor(color: string): void;
  /**
   * Show these marks (viewport px, any ids) for editing and select `selected`: the core moves and resizes them (with
   * Select, or a drawing tool that adjusts the selection). They replace what the session held, and from here the page's
   * scrolling is followed with `reproject`.
   * `onSelect` is told the selection once, unless `notify` is false (the same marks shown again, in a new place).
   */
  show(shapes: readonly Mark[], selected?: readonly string[], notify?: boolean): void;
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
  /** The marks in viewport px (without a move or a resize that is under way). */
  shapes(): Mark[];
  /** The canvas's logical size: the viewport. */
  size(): { width: number; height: number };
  /** Say a short line in the dock. */
  message(text: string): void;
  destroy(): void;
}

/** (The core has the type of a tool, and does not name it to the outside yet.) */
type Tool = ReturnType<typeof selectTool>;
type Begin = NonNullable<Tool["begin"]>;
type ToolContext = Parameters<Begin>[0];
type PointerAt = Parameters<Begin>[1];
type Gesture = NonNullable<ReturnType<Begin>>;

/** The tools that draw a mark (see `SessionTool`): a note's text is highlighted by the browser's own selection, so the core's highlighter is not one. */
const DRAWING_TOOLS = [rectTool, ellipseTool, lineTool, arrowTool, freehandTool];

/** The one page of the session's document. */
const PAGE = "main";
/** How far (px) from its line a mark is still hit: the reach of the core's select tool. */
const HIT_TOLERANCE = 6;

export function startDrawSession(options: DrawSessionOptions): DrawSession {
  const { root } = options;
  let size = viewportSize();
  const canvas = el<HTMLCanvasElement>("canvas", { className: "draw", ...size });
  root.append(canvas);

  // ── What is going on ──
  /** What a press off the marks does, see `OffMark`. */
  let offMark: OffMark = "none";
  /** Marks are shown for editing (`show`), until a press off them starts the next mark. */
  let shown = false;
  /** Marks are being loaded: the selection events that follow are not the person's. */
  let loading = false;
  let destroyed = false;
  /** This press does nothing (it was read here, or it is the page's). */
  let swallowed = false;
  /** The stroke under way began on the page off the note's box: let go without a real drag, it is a click, and makes no mark. */
  let clickOutside = false;
  /** A press on a mark is under way (a move or a resize): how far it got, and what it does when the page moves under it. */
  let edit: { reach: number; cursor: string; again(): void } | null = null;
  /** A mark is being drawn. */
  let stroke = false;
  /** What is left to do for the gesture that just ended (see `settle`). */
  let ended: (() => void) | undefined;
  /** The tool picked during a press on a mark, for when it is over (see `setTool`). */
  let pendingTool: SessionTool | undefined;
  /** Where the pointer was last seen (for the cursor after a press ends). */
  let last: Point = { x: -1, y: -1 };

  // ── The core's tools, wrapped ──
  const toolNow = (): SessionTool => doc.getSnapshot().tool as SessionTool;
  const marks = (): readonly Mark[] => doc.getPageSnapshot(PAGE);
  const picked = (): readonly Mark[] => marks().filter((mark) => selection().includes(mark.id));
  const selection = (): readonly string[] => doc.getSelection().ids;
  /** The marks with those of the gesture under way as they are shown. */
  const shownNow = (): Mark[] => {
    const moved = new Map(doc.ephemeral.get("local", PAGE)?.shapes?.map((mark) => [mark.id, mark]));
    return marks().map((mark) => moved.get(mark.id) ?? mark);
  };
  /** The gesture is worked out for those who watch only when there are any. */
  const live = (phase: LiveGesture["phase"], kind: LiveGesture["kind"], { point }: PointerAt, shapes?: readonly Mark[]): void =>
    options.onLive?.({ phase, kind, tool: kind === "draw" ? toolNow() : "select", shapes: shapes ?? doc.ephemeral.get("local", PAGE)?.shapes ?? [], point });

  const core = selectTool();
  /** A press on a mark, its handle or its frame. Under `DRAG_THRESHOLD` px of reach it is a click: nothing moves, and nothing is told. */
  const track = (start: PointerAt, gesture: Gesture, cursor: string): Gesture => {
    let at = start;
    const ids = selection();
    const isDrag = (): boolean => edit !== null && edit.reach >= DRAG_THRESHOLD;
    const show = (): void => {
      gesture.move?.(at);
      options.onEdit?.(shownNow(), "move", [...marks()]);
    };
    edit = { reach: 0, cursor, again: () => isDrag() && show() };
    const reach = (event: PointerAt): void => {
      at = event;
      const was = isDrag();
      edit!.reach = Math.max(edit!.reach, Math.hypot(at.point.x - start.point.x, at.point.y - start.point.y));
      if (isDrag() && !was) live("start", "transform", start, picked());
    };
    return {
      move(event) {
        reach(event);
        if (!isDrag()) return;
        show();
        live("move", "transform", event);
      },
      up(event) {
        reach(event);
        const moved = isDrag();
        const before = [...marks()];
        gesture.up(moved ? event : start);
        const now = [...marks()];
        if (moved) live("commit", "transform", event, now.filter((mark) => ids.includes(mark.id)));
        ended = () => {
          edit = null;
          if (moved && JSON.stringify(now) !== JSON.stringify(before)) options.onEdit?.(now, "end", before);
          // (The page may have scrolled under the press: the marks are where the page has them now.)
          else if (editing()) reproject();
        };
        return "done";
      },
      cancel() {
        gesture.cancel();
        const moved = isDrag();
        if (moved) live("cancel", "transform", at, []);
        ended = () => {
          edit = null;
          options.onCancel?.();
          if (editing()) reproject();
        };
      },
    };
  };
  /** Moves the marks in hand by a press inside their frame, off their lines, where the core's tool sees an empty page. */
  const frameMove = (ctx: ToolContext, { point: start }: PointerAt): Gesture => {
    const plan = ({ point }: PointerAt): Mark[] => picked().map((mark) => moveMark(mark, point.x - held.x, point.y - held.y));
    /** The place of the page the frame is held by: it goes with the page. */
    const first = picked()[0]!;
    const from = shapesBox([first])!;
    const grip = { x: start.x - from.x, y: start.y - from.y };
    let held = start;
    const hold = (): void => {
      const box = shapesBox(picked().slice(0, 1));
      if (box) held = { x: box.x + grip.x, y: box.y + grip.y };
    };
    return {
      move(event) {
        hold();
        ctx.preview({ kind: "transform", shapes: plan(event), hidesIds: selection() });
      },
      up(event) {
        hold();
        const moved = plan(event);
        doc.transact("Move", (tx) => moved.forEach((mark) => tx.update(mark.id, () => mark)), { origin: "user" });
        ctx.preview(null);
        return "done";
      },
      cancel: () => ctx.preview(null),
    };
  };
  const select: Tool = {
    ...core,
    begin(ctx, event) {
      if (swallowed) return null;
      const { point } = event;
      const handle = handleAt(point);
      const isOnMark = handle !== undefined || markAt(point) !== null;
      if (!isOnMark && !inFrame(point)) {
        // (A click on empty page. No box is drawn to select several: a note is taken in hand one by one, or with Shift.)
        if (!event.modifiers.shift) doc.clearSelection();
        return null;
      }
      const gesture = isOnMark ? core.begin!(ctx, event) : event.modifiers.shift ? null : frameMove(ctx, event);
      return gesture && track(event, gesture, handle ?? CURSOR_MOVING);
    },
    // (With a drawing tool this says whether a press is the select tool's.)
    hoverCursor: (ctx, event) => core.hoverCursor!(ctx, event) ?? (inFrame(event.point) ? CURSOR_MARK : null),
  };
  const drawn = DRAWING_TOOLS.map((tool): (typeof DRAWING_TOOLS)[number] => ({
    ...tool,
    begin(ctx: ToolContext, event: PointerAt): Gesture | null {
      const gesture = swallowed ? null : (tool.begin?.(ctx, event) ?? null);
      if (!gesture) return null;
      const scroll = { x: window.scrollX, y: window.scrollY };
      let at = event;
      stroke = true;
      live("start", "draw", event);
      return {
        move(next) {
          at = next;
          gesture.move?.(next);
          live("move", "draw", next);
        },
        up(next) {
          const scrolled = window.scrollX !== scroll.x || window.scrollY !== scroll.y;
          if (scrolled) gesture.cancel();
          else gesture.up(next);
          const small = clickOutside && marks().every((mark) => isSmall(mark));
          live(marks().length > 0 && !small ? "commit" : "cancel", "draw", next, small ? [] : marks());
          ended = () => {
            stroke = clickOutside = false;
            if (scrolled) options.onMessage(STROKE_CANCELLED);
            // A click off the note's box only closed it (a mark of no size is none).
            if (small) return clear();
            // One note is one mark: the stroke that ended is it. This runs inside the release itself, so the comment box is
            // open, with the focus, before any key typed after it is dispatched: none is lost.
            if (marks().length > 0) options.onDone();
            // (A mark that could not be made a note, as nothing of it is inside the window, does not stay to join the next one.)
            if (!destroyed && !editing()) clear();
          };
          return "done";
        },
        cancel() {
          gesture.cancel();
          live("cancel", "draw", at, []);
          ended = () => void (stroke = clickOutside = false);
        },
      };
    },
  }));

  const doc = createDocument({
    schema,
    tools: [select, ...drawn],
    tool: options.tool ?? "freehand",
    style: { ...MARK_STYLE, stroke: options.color ?? DEFAULT_COLOR },
    // (Undo is the overlay's, one for all the notes.)
    history: false,
  });
  doc.on("selectionChange", ({ ids }) => {
    if (!loading) options.onSelect?.([...ids]);
  });
  const view = mountView(doc, canvas, {
    pageId: PAGE,
    // (Marks that scrolled out of the window must not be pulled back to its edge.)
    boundsPolicy: "allow",
    // Notes is mouse-only for now: the core takes no finger or pen, and the page still scrolls under a finger while a note is
    // being added.
    touch: false,
    // One note is one mark, and the mark just drawn stays in hand whichever tool drew it: with Pen, Box or Oval on, a press on
    // its handles or its line resizes or moves it, as Select would, and the tool stays. (Any other press draws the next mark.)
    selectionAdjustingTools: drawn.map(({ id }) => id),
    // (The cursors are this session's, see `CURSOR_MARK`.)
    cursors: false,
    // Called at a press before the view reads it: what it changes (the tool, the selection, the marks) is what this very
    // press sees.
    onBeforePress(event) {
      pointerId = event.pointerId;
      beforePress(event);
    },
  });
  view.resize(size);
  const message = options.onMessage;

  /** A press off the marks starts the next one. */
  const drawingOn = (): boolean => offMark === "next" && toolNow() !== "select";
  /** The marks shown are edited, not drawn: with Select, or with a drawing tool that adjusts them (`selectionAdjustingTools`). */
  const editing = (): boolean => shown || toolNow() === "select";
  const isSmall = (mark: Mark): boolean => {
    const { width, height } = shapesBox([mark])!;
    return Math.max(width, height) < DRAG_THRESHOLD;
  };

  /** These marks in the place of all there are, with these selected. */
  function load(next: readonly Mark[], ids: readonly string[]): void {
    const now = marks();
    loading = true;
    doc.transact("Load", (tx) => {
      for (const { id } of now) tx.remove(id);
      for (const mark of next) tx.add(PAGE, mark);
      tx.select(ids);
    });
    loading = false;
  }
  function clear(): void {
    if (marks().length > 0) load([], []);
  }

  // ── What a point is on ──
  /** What the core's select tool asks of the page it works on. */
  const context = { doc, pageId: PAGE, pageSize: null, scale: 1, canEdit: true, measure: { measureWidth: () => 0 } } as unknown as ToolContext;
  /** The cursor of the handle of the selected mark at this point (within the reach the core's select tool has), if any. */
  const handleAt = (point: Point): string | undefined => {
    const cursor = core.hoverCursor!(context, { point, pointerType: "mouse" } as PointerAt);
    return cursor && cursor !== CURSOR_MARK ? cursor : undefined;
  };
  const markAt = (point: Point): Mark | null => schema.findTopmost(marks(), point, { tolerance: HIT_TOLERANCE });
  /** Is the point inside the frame of the selected marks (their combined box), where the marks in hand are grabbed (see `frameGrab`)? */
  const inFrame = (at: Point): boolean => {
    const frame = editing() && options.frameGrab?.() ? shapesBox(picked()) : null;
    return frame !== null && at.x >= frame.x && at.x <= frame.x + frame.width && at.y >= frame.y && at.y <= frame.y + frame.height;
  };
  /** Is the press at `at` on the selected mark's handles or on a mark's stroke, or inside the frame of the mark in hand? */
  const onMark = (at: Point): boolean => handleAt(at) !== undefined || markAt(at) !== null || inFrame(at);

  // ── The cursor, and what the canvas takes ──
  let toolCursor = { key: "", css: "" };
  /** The cursor over empty page: the drawing tool's when a press there draws, else Select's. */
  const emptyCursor = (): string => {
    const tool = editing() && !drawingOn() ? "select" : toolNow();
    const { stroke: color } = doc.getSnapshot().style;
    const key = `${tool} ${color}`;
    if (toolCursor.key !== key) toolCursor = { key, css: cursorToCss(CURSORS[tool], tool === "select" ? undefined : color) };
    return toolCursor.css;
  };
  const cursorAt = (at: Point): string => (editing() && (handleAt(at) ?? (markAt(at) || inFrame(at) ? CURSOR_MARK : undefined))) || emptyCursor();
  const setCursor = (): void => canvas.style.setProperty("--cursor", edit?.cursor ?? cursorAt(last));
  /** A button is down (a press that began on the page, with `page`, is a text selection going on: what takes it is not changed until it ends). */
  let down = false;
  /** With `page`: the canvas takes only the presses on the marks and their handles, and the rest go to the page. */
  const route = (): void => {
    if (down) return;
    canvas.style.pointerEvents = offMark === "page" && editing() && !edit && !onMark(last) ? "none" : "";
  };

  // ── Scroll rule 3: the marks shown follow the page ──
  /** Marks shown for editing: put them where the page has them now (after a scroll or a resize), keeping the selection. */
  function reproject(): void {
    if (destroyed) return;
    const next = options.reproject?.();
    const now = marks();
    if (!next || JSON.stringify(next) === JSON.stringify(now)) return;
    const by = new Map(next.map((mark) => [mark.id, mark]));
    if (now.length === by.size && now.every(({ id }) => by.has(id))) doc.reprojectPage(PAGE, (mark) => by.get(mark.id)!);
    // (Not in the middle of a move: what is held stays.)
    else if (!edit) load(next, selection().filter((id) => by.has(id)));
    edit?.again();
  }
  let frame = 0;
  const onScroll = (): void => {
    if (stroke || frame) return;
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      if (stroke || !editing()) return;
      reproject();
      // (The marks moved under a pointer that did not: what the canvas takes is read again.)
      route();
      setCursor();
    });
  };
  // Capturing: the scroll of an element does not bubble, but a capturing listener on the window sees it (and the
  // page's own), so one listener serves the page and every scroller around a mark, for the session's life.
  window.addEventListener("scroll", onScroll, { capture: true, passive: true });

  // ── Scroll rule 1 ──
  // Non-passive, for as long as the session lives: it cancels the wheel during a stroke, and forwards it otherwise.
  const onWheel = (event: WheelEvent): void => {
    if (stroke) return event.preventDefault();
    if (event.ctrlKey) return; // a zoom or a pinch
    const unit = event.deltaMode ? 16 : 1; // lines (or pages: near enough) or pixels
    // The innermost scroller that moves takes the wheel; when none can (all at their end), the page scrolls. An axis
    // that is `hidden` is not scrolled by a wheel (0), so a carousel does not take a vertical wheel.
    for (const scroller of scrollersAt(root.host, event.clientX, event.clientY)) {
      const { overflowX, overflowY } = window.getComputedStyle(scroller);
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

  // ── The press, and the end of a gesture ──
  /** The press that is going on does not take the focus (a comment being typed keeps its caret). */
  let keepsFocus = false;
  /** The pointer of the view's last press. */
  let pointerId = 0;
  /** The last press was a finger's or a pen's, which the view does not take (`touch: false`). */
  let byTouch = false;
  function beforePress(event: MouseEvent): void {
    swallowed = keepsFocus = false;
    // (The marks are where the page has them now, even if the page scrolled this very frame.)
    if (editing()) reproject();
    const at = (last = { x: event.clientX, y: event.clientY });
    // With `page` the canvas takes only the presses on the marks. One that comes anyway (the page scrolled the mark away in the very
    // frame of the press, so what the canvas takes was not yet read again) is not the core's: the tool it is still on, Pen say, would
    // draw a line that is saved nowhere.
    if (offMark === "page" && shown && !onMark(at)) {
      swallowed = true;
      return route();
    }
    const isSelect = toolNow() === "select";
    const hit = editing() && handleAt(at) === undefined ? markAt(at) : null;
    // A Shift press on a mark toggles it in or out of the selection, as with Select. (With a drawing tool Shift is the core's for
    // the drag. The mark in hand with Pen, Box or Oval keeps the Select behaviour, so the press is read here.)
    if (hit && event.shiftKey && !isSelect) {
      doc.select([hit.id], "toggle");
      swallowed = keepsFocus = true;
      return;
    }
    if ((drawingOn() || (offMark === "none" && editing())) && (!editing() || !onMark(at))) {
      // The note's box closes (the overlay does it, or says it did not). With `next`, this very press draws the next
      // mark: the marks shown go before the view reads the press, so it finds nothing to adjust,
      // and what follows is the start of any stroke.
      const saved = options.onOutside?.() === true;
      if (destroyed) return;
      if (saved && drawingOn()) {
        clickOutside = true;
        offMark = "none";
        if (editing()) {
          shown = false;
          clear();
        }
      }
    }
    if (editing()) {
      keepsFocus = true;
      if (toolNow() === "select") return;
      // A drawing tool adjusts what is selected: a press on a mark that is not takes it in hand first. Off the marks, with marks
      // shown and no next one asked for, it does nothing.
      if (hit && !selection().includes(hit.id)) doc.select([hit.id]);
      swallowed = !onMark(at);
    }
  }
  /**
   * A tap, which comes as the mouse events a browser sends after it (a swipe sends none: it scrolls the page). It draws
   * nothing and moves nothing, but it is a press: off the marks it closes the note's box, and with Select it picks a mark.
   */
  const onTap = (event: MouseEvent): void => {
    beforePress(event);
    if (destroyed) return;
    // (No stroke follows it.)
    clickOutside = false;
    if (toolNow() === "select" && !swallowed) {
      const hit = markAt(last);
      if (hit) doc.select([hit.id]);
      else if (!onMark(last)) doc.clearSelection();
    }
    setCursor();
  };
  const onMouseDown = (event: MouseEvent): void => {
    // (Not beside a mouse that is in the middle of something.)
    if (byTouch && event.button === 0 && !edit && !stroke) onTap(event);
    if (keepsFocus) event.preventDefault();
  };
  canvas.addEventListener("mousedown", onMouseDown);

  /** After the view has read an event: what the gesture that ended in it means for the notes. */
  const settle = (): void => {
    const run = ended;
    ended = undefined;
    if (!run || destroyed) return;
    run();
    if (destroyed) return;
    if (pendingTool) useTool(pendingTool);
    setCursor();
    route();
  };
  const useTool = (tool: SessionTool): void => {
    pendingTool = undefined;
    doc.setTool(tool);
  };
  // (Registered after the view's own on the same element, so each runs after it. `pointermove`: a release that nobody saw, outside
  // the window, is found out by the next move, and the view ends its gesture then; see `onMove` too.)
  const after = ["pointerdown", "pointermove", "pointerup", "pointercancel", "lostpointercapture"] as const;
  const onAfter = (event: PointerEvent): void => {
    settle();
    if (event.type !== "pointerdown") return;
    byTouch = event.pointerType === "touch" || event.pointerType === "pen";
    if (!destroyed) setCursor();
  };
  for (const type of after) canvas.addEventListener(type, onAfter);

  // The pointer, while the marks are shown for editing: the cursor of what it is over, and what the canvas takes.
  const onMove = (event: MouseEvent): void => {
    last = { x: event.clientX, y: event.clientY };
    down = event.buttons !== 0;
    if (edit) {
      // The button is up and the release never came, nor a move on the canvas that says so (the view ends the gesture at one): it is
      // replayed for the view, which keeps the mark where it is now.
      if (!down) canvas.dispatchEvent(new window.PointerEvent("pointerup", { pointerId, pointerType: "mouse", clientX: last.x, clientY: last.y }));
      return;
    }
    if (editing()) route();
    setCursor();
  };
  window.addEventListener("mousemove", onMove, { capture: true, passive: true });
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
  window.addEventListener("mousedown", onPress, { capture: true, passive: true });
  window.addEventListener("mouseup", onRelease, { capture: true, passive: true });

  const onResize = (): void => {
    size = viewportSize();
    view.resize(size);
    // The page may have reflowed: the marks shown for editing follow their content (the notes layer places first).
    if (editing()) onScroll();
  };
  window.addEventListener("resize", onResize, { passive: true });
  setCursor();

  return {
    canvas,
    setTool(tool) {
      // A tool picked in the middle of a press on a mark (a key, the hold) waits for its end: the document's tool really changes, and
      // that would throw the move or the resize away.
      if (edit) pendingTool = tool;
      else {
        useTool(tool);
        // (A stroke under way ends with its tool.)
        settle();
        setCursor();
      }
    },
    setColor(color) {
      doc.setStyle({ ...MARK_STYLE, stroke: color });
      setCursor();
    },
    show(shapes, selected = [], notify = true) {
      if (edit) {
        doc.cancelGesture();
        edit = null;
        ended = undefined;
      }
      shown = true;
      const ids = selected.filter((id) => shapes.some((shape) => shape.id === id));
      load(shapes, ids);
      // (The pointer says what it is over.)
      setCursor();
      // One event for the selection, the final one (not the empty one that loading the marks makes first).
      if (notify) options.onSelect?.(ids);
    },
    gesturing: () => edit !== null && !destroyed,
    drawing: () => stroke && !destroyed,
    cancelGesture() {
      if (!edit || destroyed) return false;
      doc.cancelGesture();
      settle();
      return true;
    },
    setOffMark(mode) {
      offMark = mode;
      route();
      setCursor();
    },
    selection: () => [...selection()],
    deselect: () => doc.clearSelection(),
    shapes: () => [...marks()],
    size: () => size,
    message,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (frame) window.cancelAnimationFrame(frame);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("mousedown", onMouseDown);
      for (const type of after) canvas.removeEventListener(type, onAfter);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("mousemove", onMove, true);
      window.removeEventListener("mousedown", onPress, true);
      window.removeEventListener("mouseup", onRelease, true);
      window.removeEventListener("resize", onResize);
      view.destroy();
      doc.destroy();
      canvas.remove();
    },
  };
}
