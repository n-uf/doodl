import type {
  BaseShape,
  Bounds,
  DoodlDocument,
  PageView,
  PageViewOptions,
  Point,
  ShapeId,
  ShapeStyle,
  Size,
  ToolContext,
  ToolDef,
  ToolGesture,
  ToolPointerEvent,
  ViewTransform,
} from "../contracts";
import { cursorToCss } from "../kernel/cursors";
import { isSameList } from "../kernel/same-list";
import { isPainted } from "../kernel/styles";
import { type ClickSink, type RepaintSource, SHAPE_CLICK, VIEW_CHANGE } from "../kernel/view-signal";
import { isInside, shiftInto } from "./bounds";
import { createMeasurer } from "./measure";
import { cullShapes } from "./paint-shapes";
import { clickGesture, findAt, isClickable, isPickable, type ViewToolContext } from "./tool-context";

/** With more shapes than this, those that rest are painted once while something is drawn or dragged. */
const DENSE_PAGE = 150;
/** A finger or a pen that moves farther is no tap, in CSS pixels. */
const TAP_SLOP = 10;
/** What the second press of a double click may be away from the first: milliseconds, and CSS pixels by a mouse and by a finger. */
const DOUBLE_TIME = 500;
const DOUBLE_SLOP = 5;
const DOUBLE_SLOP_TOUCH = 24;

/** A pointer that is down. */
interface Press {
  readonly id: number;
  readonly type: string;
  /** Left to the browser, which scrolls the page with it. If it does not, it is a tap, and the view's. */
  readonly tap?: { readonly event: ToolPointerEvent; readonly x: number; readonly y: number; readonly isHeard: boolean };
}

/** The gesture of a tool, from its press to its end. */
interface Open {
  gesture: ToolGesture | null;
  /** It went on after a release: a polygon. */
  isKept: boolean;
  /** Tells the document that it is over. */
  end(): void;
}

/** Shows a page of a document on a canvas and takes the pointer there. */
export function mountView<TShape extends BaseShape>(
  doc: DoodlDocument<TShape>,
  canvas: HTMLCanvasElement,
  initialOptions: PageViewOptions = {}
): PageView<TShape> {
  const screen = canvas.getContext("2d");
  if (!screen) throw new Error("doodl: the canvas has no 2D context");
  const { schema } = doc;
  const page = canvas.ownerDocument;
  const win = page.defaultView ?? window;
  const { pageId = doc.getSnapshot().activePageId } = initialOptions;
  const select = doc.tools.find(({ id }) => id === "select");
  const measure = createMeasurer(page, screen);

  let options: PageViewOptions = initialOptions;
  let transform: ViewTransform = { scale: 1, offset: { x: 0, y: 0 } };
  let size: Size = { width: canvas.clientWidth || canvas.width, height: canvas.clientHeight || canvas.height };
  let isDestroyed = false;

  const isReadOnly = (): boolean => !!options.readOnly || doc.getSnapshot().readOnly;
  /** The tool a press is for. Where nothing can be changed, things can still be selected. */
  const toolNow = (): ToolDef | undefined => {
    if (isReadOnly()) return select;
    const { tool } = doc.getSnapshot();
    return doc.tools.find(({ id }) => id === tool);
  };
  /** Whether a press on the selection adjusts it with this tool. */
  const adjusts = (tool: ToolDef | undefined): boolean =>
    !!tool && !tool.textAction && (tool === select || (options.selectionAdjustingTools?.includes(tool.id) ?? !!tool.adjustsSelection));

  // ---------------------------------------------------------------------------
  // Painting
  // ---------------------------------------------------------------------------

  let frame = 0;
  let bounds = new WeakMap<TShape, Bounds>();
  /** The shapes that rest, painted once, and what they were painted from. */
  let backdrop: { readonly image: HTMLCanvasElement | OffscreenCanvas; readonly from: readonly unknown[] } | null = null;

  const boundsOf = (shape: TShape): Bounds => {
    let known = bounds.get(shape);
    if (!known) bounds.set(shape, (known = schema.bounds(shape, measure)));
    return known;
  };

  const setCssSize = (): void => {
    canvas.style.width = `${size.width}px`;
    canvas.style.height = `${size.height}px`;
  };

  const requestRender = (): void => {
    if (!frame && !isDestroyed) frame = win.requestAnimationFrame(renderNow);
  };

  function renderNow(): void {
    win.cancelAnimationFrame(frame);
    frame = 0;
    if (isDestroyed) return;
    const { scale, offset } = transform;
    const { minStrokePx, backgroundColor, maxDpr = Infinity } = options;
    const dpr = Math.min(win.devicePixelRatio || 1, maxDpr);
    const width = Math.round(size.width * dpr);
    const height = Math.round(size.height * dpr);
    // (setting it wipes the canvas, also when it is the same)
    if (canvas.width !== width || canvas.height !== height) {
      const { clientWidth, clientHeight } = canvas;
      canvas.width = width;
      canvas.height = height;
      // A canvas without a size in CSS has that of its pixels, which are more on a fine screen.
      if (canvas.clientWidth !== clientWidth || canvas.clientHeight !== clientHeight) setCssSize();
    }

    const { renderConfig } = doc;
    const shapes = doc.getPageSnapshot(pageId);
    const entries = doc.getEphemeralSnapshot(pageId);
    const hidden = entries.flatMap(({ hidesIds = [] }) => hidesIds);
    const clip = { x: -offset.x / scale, y: -offset.y / scale, width: size.width / scale, height: size.height / scale };

    const paint = (ctx: CanvasRenderingContext2D, list: readonly TShape[], hidesIds?: ReadonlySet<ShapeId>): void => {
      ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * offset.x, dpr * offset.y);
      schema.render(ctx, cullShapes(schema, list, clip, { scale, minStrokePx }, boundsOf), { ...renderConfig, scale, dpr, minStrokePx, measure, hidesIds });
    };
    const paintBase = (ctx: CanvasRenderingContext2D): void => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, width, height);
      if (backgroundColor) {
        ctx.fillStyle = backgroundColor;
        ctx.fillRect(0, 0, width, height);
      }
      paint(ctx, shapes, new Set(hidden));
    };

    if (shapes.length > DENSE_PAGE && width && height && entries.some(({ kind }) => kind === "draw" || kind === "transform")) {
      const from = [shapes, renderConfig, transform, minStrokePx, backgroundColor, width, height, ...hidden];
      if (!backdrop || !isSameList(from, backdrop.from)) {
        const image = backdrop?.image ?? (typeof OffscreenCanvas === "function" ? new OffscreenCanvas(width, height) : page.createElement("canvas"));
        image.width = width;
        image.height = height;
        const ctx = image.getContext("2d") as CanvasRenderingContext2D | null;
        if (ctx) paintBase(ctx);
        backdrop = ctx && { image, from };
      }
    } else backdrop = null;
    if (backdrop) {
      screen!.setTransform(1, 0, 0, 1, 0, 0);
      screen!.clearRect(0, 0, width, height);
      screen!.drawImage(backdrop.image, 0, 0);
    } else paintBase(screen!);

    for (const entry of entries) paint(screen!, entry.shapes ?? []);
    screen!.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * offset.x, dpr * offset.y);
    screen!.save();
    const pageSize = doc.getPageSize(pageId) ?? { width: size.width / scale, height: size.height / scale };
    const isRunning = doc.effects?.paint(screen!, pageId, performance.now(), scale, pageSize);
    screen!.restore();
    const tool = toolNow();
    for (const one of new Set([select, tool])) {
      screen!.save();
      one?.renderOverlay?.(screen!, toolContext);
      screen!.restore();
    }
    if (isRunning) requestRender();
  }

  // ---------------------------------------------------------------------------
  // What a tool works with
  // ---------------------------------------------------------------------------

  let open: Open | null = null;
  let press: Press | null = null;
  let isPreviewed = false;
  let edit: ShapeId | Point | null = null;
  /** A finger release just opened the text editor: cancel its `touchend` so compatibility mouse events do not blur it. */
  let keepEditorFocus = false;
  /** How many presses there have been. */
  let presses = 0;

  const openEditor = (isTouch = false): void => {
    const target = edit;
    edit = null;
    if (target === null || !options.onEditText) return;
    const opened = presses;
    options.onEditText(typeof target === "string" ? { shapeId: target } : { point: target });
    // (a press that came while the editor opened is a new one: the focus is its business)
    if (isTouch && !isDestroyed && opened === presses) keepEditorFocus = true;
  };

  /** One for the life of the view; what it says is as it is now. */
  const context: ViewToolContext<TShape> = {
    doc,
    pageId,
    measure,
    get pageSize() {
      return doc.getPageSize(pageId);
    },
    get scale() {
      return transform.scale;
    },
    get style(): ShapeStyle {
      return { ...doc.getSnapshot().style, ...toolNow()?.styleOverride };
    },
    get textStyle() {
      return doc.getSnapshot().textStyle;
    },
    get canEdit() {
      return !isReadOnly() && adjusts(toolNow());
    },
    get boundsPolicy() {
      return options.boundsPolicy;
    },
    preview(entry) {
      // (a gesture that is over shows nothing any more)
      if (entry && open) doc.ephemeral.set({ actorId: "local", pageId, ...entry });
      else if (isPreviewed) doc.ephemeral.clear("local", pageId);
      isPreviewed = !!entry && !!open;
    },
    /**
     * The one place that selects what was drawn, in the transaction that adds it: one `change`, one
     * `selectionChange`, and undo and redo bring the selection along. It does so for a tool that adjusts the
     * selection (by itself or in this view), whose next press can then move what it drew. Of the built-in tools
     * those are all but the freehand and the highlighter: ink goes on, stroke after stroke, and leaves the
     * selection as it was. A tool's `selectOnCommit` overrules that.
     */
    commit(shape, label = "Add") {
      if (isReadOnly()) return false;
      const tool = toolNow();
      const isSelected = tool?.selectOnCommit ?? (!!tool?.adjustsSelection || adjusts(tool));
      const { boundsPolicy = "constrain" } = options;
      const pageSize = doc.getPageSize(pageId);
      let placed = shape;
      if (pageSize && boundsPolicy !== "allow") {
        const area = { x: 0, y: 0, ...pageSize };
        const around = schema.bounds(shape, measure);
        if (!isInside(around, area)) {
          if (boundsPolicy === "reject") return false;
          const { x: dx, y: dy } = shiftInto(around, area);
          if (dx || dy) placed = schema.transform(shape, { kind: "translate", dx, dy }, measure);
        }
      }
      const add = doc.transact(
        label,
        (tx) => {
          tx.add(pageId, placed);
          if (isSelected) tx.select([placed.id]);
        },
        { origin: "user" }
      );
      return add !== null;
    },
    editText(target) {
      edit = target;
      // The browser moves the focus with the press: an editor that opened before its end would lose it.
      if (!press) openEditor();
    },
    emitShapeClick(shape, point, modifiers) {
      (doc as ClickSink<TShape>)[SHAPE_CLICK]?.({ id: shape.id, pageId, shape, point, bounds: boundsOf(shape), modifiers });
    },
  };
  // (the tools know the shapes of the document only as shapes)
  const toolContext = context as unknown as ToolContext;

  // ---------------------------------------------------------------------------
  // Gestures
  // ---------------------------------------------------------------------------

  /**
   * Where nothing can be changed: the shape a press here clicks, whatever the tool. (Else the select tool tells of clicks.)
   * One on top of it that the press selects covers it.
   */
  const clickableAt = (point: Point): BaseShape | null => {
    // (a page that has nothing to click here is not searched for what covers it)
    const shape = isReadOnly() ? findAt(toolContext, point, isClickable) : null;
    return shape && select && findAt(toolContext, point, isPickable) !== shape ? null : shape;
  };

  /** The gesture came to its own end. */
  const finish = (own: Open): void => {
    if (open !== own) return;
    context.preview(null);
    open = null;
    own.end();
    requestRender();
  };

  const begin = (tool: Pick<ToolDef, "begin">, event: ToolPointerEvent): void => {
    const own: Open = {
      gesture: null,
      isKept: false,
      end: doc.beginGesture({
        pageId,
        cancel() {
          if (open !== own) return;
          open = null;
          own.gesture?.cancel();
          context.preview(null);
          requestRender();
        },
        // (asked for each time: the document takes a gesture without it for one that cannot)
        get takeBack() {
          return own.gesture?.takeBack && (() => own.gesture!.takeBack!());
        },
      }),
    };
    open = own;
    try {
      own.gesture = tool.begin?.(toolContext, event) ?? null;
    } finally {
      // (what `begin` did may have ended it, a tool that was changed for instance)
      if (open !== own) own.gesture?.cancel();
      else if (!own.gesture) finish(own);
    }
  };

  /** The browser took the pointer away, or a second finger came: what the press did is taken back. */
  const dropPress = (): void => {
    const { id } = press!;
    // (first: a capture that ends asks here again whether there is a press)
    press = edit = null;
    keepEditorFocus = false;
    try {
      canvas.releasePointerCapture(id);
    } catch {
      // (the pointer is gone, or it never was captured)
    }
    // Of an open polygon only this press's own point goes.
    if (open && !(open.isKept && open.gesture?.takeBack?.())) doc.cancelGesture();
  };

  const start = (event: ToolPointerEvent): void => {
    doc.setActivePage(pageId);
    const tool = toolNow();
    const shape = clickableAt(event.point);
    if (open) open.gesture?.down?.(event);
    else if (shape) {
      const clicks = (ctx: ToolContext): ToolGesture => {
        // (it selects, and begins nothing on a shape)
        tool?.begin?.(ctx, event);
        return clickGesture(ctx, event, shape);
      };
      begin({ begin: clicks }, event);
    } else if (tool && !tool.textAction) {
      const isAdjusting = tool !== select && adjusts(tool) && select?.hoverCursor?.(toolContext, event);
      // (with another tool Shift belongs to the drag, and takes nothing out of the selection)
      if (isAdjusting) begin(select!, { ...event, modifiers: { ...event.modifiers, shift: false } });
      else begin(tool, event);
    }
    hover = event;
    updateCursor(true);
    requestRender();
  };

  const release = (event: ToolPointerEvent): void => {
    const own = open;
    let state: "done" | "open" = "done";
    try {
      if (own?.gesture) state = own.gesture.up(event);
    } finally {
      press = null;
      if (own && state === "done") finish(own);
      else if (own) own.isKept = true;
    }
    hover = event.pointerType === "touch" ? null : event;
    updateCursor();
    requestRender();
    openEditor(event.pointerType === "touch");
  };

  // ---------------------------------------------------------------------------
  // The pointer
  // ---------------------------------------------------------------------------

  /** Where a pointer that is not down is. */
  let hover: ToolPointerEvent | null = null;
  let pressure = 0.5;
  let click = { time: -Infinity, x: 0, y: 0, count: 0 };

  /** From client coordinates to the canvas's own CSS pixels, also when it is shown larger or smaller by a CSS transform. */
  const place = () => {
    const box = canvas.getBoundingClientRect();
    const zoomX = box.width / canvas.offsetWidth || 1;
    const zoomY = box.height / canvas.offsetHeight || 1;
    return {
      zoomX: Number.isFinite(zoomX) ? zoomX : 1,
      zoomY: Number.isFinite(zoomY) ? zoomY : 1,
      left: box.left + canvas.clientLeft * zoomX,
      top: box.top + canvas.clientTop * zoomY,
    };
  };
  const toPageBy = ({ zoomX, zoomY, left, top }: ReturnType<typeof place>, client: Point): Point => ({
    x: ((client.x - left) / zoomX - transform.offset.x) / transform.scale,
    y: ((client.y - top) / zoomY - transform.offset.y) / transform.scale,
  });

  const read = (event: PointerEvent): ToolPointerEvent => {
    const at = place();
    // A mouse has none, and at the release every pointer says 0: the last one stands.
    const pressureOf = (part: PointerEvent): number => (pressure = event.pointerType !== "mouse" && part.pressure > 0 ? part.pressure : pressure);
    const parts = event.getCoalescedEvents?.() ?? [];
    const last = parts.at(-1);
    const all = last && last.clientX === event.clientX && last.clientY === event.clientY ? parts : [...parts, event];
    const coalesced = all.map((part) => ({ point: toPageBy(at, { x: part.clientX, y: part.clientY }), pressure: pressureOf(part) }));
    return {
      ...coalesced.at(-1)!,
      coalesced,
      pointerType: event.pointerType === "touch" || event.pointerType === "pen" ? event.pointerType : "mouse",
      modifiers: { shift: event.shiftKey, ctrl: event.ctrlKey || event.metaKey, alt: event.altKey },
      clickCount: click.count,
    };
  };

  const countClick = (event: PointerEvent): void => {
    const { timeStamp: time, clientX: x, clientY: y } = event;
    const slop = event.pointerType === "mouse" ? DOUBLE_SLOP : DOUBLE_SLOP_TOUCH;
    const isNext = time - click.time <= DOUBLE_TIME && Math.hypot(x - click.x, y - click.y) <= slop;
    click = { time, x, y, count: isNext ? click.count + 1 : 1 };
  };

  /** Whether a finger or a pen here is for the tool. If not, the page scrolls. */
  const ownsTouch = (point: Point): boolean => {
    const tool = toolNow();
    if (isReadOnly() || !tool || tool.textAction) return false;
    return !!open || (tool.ownsTouch?.(toolContext, point) ?? true) || (adjusts(tool) && !!select?.ownsTouch?.(toolContext, point));
  };

  const onDown = (event: PointerEvent): void => {
    presses++;
    keepEditorFocus = false;
    const { pointerId: id, pointerType: type } = event;
    const isTouch = type === "touch";
    if (press && press.id !== id) {
      // Two fingers zoom the page. (Beside a mouse or a pen a finger is only a hand that rests.)
      if (isTouch && press.type === type) dropPress();
      return;
    }
    // A press whose release never came.
    if (press) dropPress();
    if (event.button !== 0 || (isTouch && !event.isPrimary)) return;
    const mayScroll = isTouch || type === "pen";
    if (mayScroll && options.touch === false) return;

    pressure = 0.5;
    const isOwned = (): boolean => !mayScroll || ownsTouch(read(event).point);
    // (of a touch that may be the page's the host hears when it was a tap)
    const isHeard = isOwned();
    if (isHeard) options.onBeforePress?.(event, read(event).point);
    if (isDestroyed) return;
    if (!isOwned()) {
      press = { id, type, tap: { event: read(event), x: event.clientX, y: event.clientY, isHeard } };
      return;
    }
    press = { id, type };
    try {
      canvas.setPointerCapture(id);
    } catch {
      // (an event a script made has no pointer to capture)
    }
    countClick(event);
    start(read(event));
  };

  const onMove = (event: PointerEvent): void => {
    if (press) {
      if (press.id !== event.pointerId || press.tap) return;
      // The mouse was released where the page did not see it.
      if (event.pointerType === "mouse" && !event.buttons) return onUp(event);
      if (!open) return;
      open.gesture?.move?.(read(event));
      requestRender();
    } else if (event.pointerType !== "touch") {
      hover = read(event);
      if (open) {
        open.gesture?.move?.(hover);
        requestRender();
      } else updateCursor();
    }
  };

  const onUp = (event: PointerEvent): void => {
    if (press?.id !== event.pointerId) return;
    const { tap } = press;
    if (!tap) return release(read(event));
    press = null;
    if (Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > TAP_SLOP) return;
    if (!tap.isHeard) options.onBeforePress?.(event, tap.event.point);
    const tool = toolNow();
    if (isDestroyed || (!isReadOnly() && (!tool || tool.textAction))) return;
    press = { id: event.pointerId, type: event.pointerType };
    countClick(event);
    start({ ...tap.event, clickCount: click.count });
    // (where it was pressed: what a tap may drift would be a drag to the tool)
    const { point, coalesced } = tap.event;
    release({ ...read(event), point, coalesced });
  };

  const onCancel = (event: PointerEvent): void => {
    if (event.type === "pointercancel") keepEditorFocus = false;
    if (press?.id === event.pointerId) dropPress();
  };

  /** While a finger draws, the page does not scroll under it. */
  const onTouchMove = (event: TouchEvent): void => {
    if (press && !press.tap && event.cancelable) event.preventDefault();
  };

  /** After a finger opens the text editor, compatibility mouse events must not take its focus away. */
  const onTouchEnd = (event: TouchEvent): void => {
    if (!keepEditorFocus) return;
    keepEditorFocus = false;
    if (event.cancelable) event.preventDefault();
  };

  // ---------------------------------------------------------------------------
  // The canvas's own style
  // ---------------------------------------------------------------------------

  const hostStyle = new Map<string, string>();
  const setStyle = (name: string, value: string | undefined): void => {
    const { style } = canvas;
    if (!hostStyle.has(name)) hostStyle.set(name, style.getPropertyValue(name));
    style.setProperty(name, value ?? hostStyle.get(name)!);
  };

  let drawn: { readonly from: readonly unknown[]; readonly css: string } | null = null;
  const toolCursor = (tool: ToolDef): string => {
    const { cursors } = options;
    const own = cursors && cursors[tool.id];
    if (cursors === false || own !== undefined) return own || "";
    const { cursor } = tool;
    if (!cursor) return "";
    const { stroke, fill } = context.style;
    const { color } = context.textStyle;
    // In the colour the tool draws in.
    const ink = !tool.shapeType ? undefined : tool.shapeType === "text" ? (color ?? fill) : isPainted(stroke) ? stroke : fill;
    const from = [cursor, ink];
    if (!drawn || !isSameList(from, drawn.from)) drawn = { from, css: cursorToCss(cursor, isPainted(ink) ? ink : undefined) };
    return drawn.css;
  };

  let shownCursor: string | null = null;
  /** The cursor says what a press would do here. During a drag it stays as it was at the press. */
  function updateCursor(isPressed = false): void {
    if (press && open && !isPressed) return;
    const tool = toolNow();
    let cursor = hover && clickableAt(hover.point) ? "pointer" : "";
    if (!isReadOnly() && tool) {
      const isOver = hover && !tool.textAction && (!open || press);
      const over = isOver && ((adjusts(tool) && select?.hoverCursor?.(toolContext, hover!)) || tool.hoverCursor?.(toolContext, hover!));
      cursor = over || toolCursor(tool);
    }
    if (cursor === shownCursor) return;
    shownCursor = cursor;
    setStyle("cursor", cursor);
  }

  /** What the browser may do with a finger: pinch always, and scroll where the tool leaves it some touches. */
  const updateTouchAction = (): void => {
    const tool = toolNow();
    const isPages = !tool || tool.textAction || options.touch === false;
    setStyle("touch-action", isPages ? undefined : isReadOnly() || tool.ownsTouch ? "pan-x pan-y pinch-zoom" : "pinch-zoom");
  };

  // ---------------------------------------------------------------------------
  // The document
  // ---------------------------------------------------------------------------

  const readState = (): readonly unknown[] => {
    const { selection, tool, readOnly } = doc.getSnapshot();
    return [doc.getPageSnapshot(pageId), selection.byPage.get(pageId), tool, readOnly, doc.renderConfig];
  };
  let state = readState();
  let entries = doc.getEphemeralSnapshot(pageId);

  const listeners = new AbortController();
  const { signal } = listeners;
  const unsubscribe = [
    doc.subscribe(() => {
      updateCursor();
      updateTouchAction();
      // (the change of another page is not painted here)
      const now = readState();
      if (isSameList(state, now)) return;
      state = now;
      requestRender();
    }),
    doc.subscribeEphemeral(() => {
      const now = doc.getEphemeralSnapshot(pageId);
      if (now === entries) return;
      entries = now;
      requestRender();
    }),
    doc.on("locate", (event) => {
      if (event.pageId === pageId) requestRender();
    }),
    (doc.effects as Partial<RepaintSource> | null)?.onRepaint?.((id) => {
      if (id === pageId) requestRender();
    }),
  ];
  canvas.addEventListener("pointerdown", onDown, { signal });
  canvas.addEventListener("pointermove", onMove, { signal });
  canvas.addEventListener("pointerup", onUp, { signal });
  canvas.addEventListener("pointercancel", onCancel, { signal });
  canvas.addEventListener("lostpointercapture", onCancel, { signal });
  canvas.addEventListener("touchmove", onTouchMove, { signal, passive: false });
  canvas.addEventListener("touchend", onTouchEnd, { signal, passive: false });
  // (the zoom of the browser changes the device pixel ratio)
  win.addEventListener("resize", requestRender, { signal });
  page.fonts?.addEventListener?.(
    "loadingdone",
    () => {
      measure.clear();
      bounds = new WeakMap();
      backdrop = null;
      requestRender();
    },
    { signal }
  );

  const setTransform: PageView["setTransform"] = ({ scale = transform.scale, offset = transform.offset }) => {
    if (!(scale > 0 && Number.isFinite(scale + offset.x + offset.y))) return;
    transform = { scale, offset };
    requestRender();
  };

  setTransform(initialOptions);
  // A drag that begins here selects no text of the page.
  setStyle("-webkit-user-select", "none");
  setStyle("user-select", "none");
  updateCursor();
  updateTouchAction();
  requestRender();

  return {
    doc,
    canvas,
    pageId,
    get readOnly() {
      return isReadOnly();
    },
    get transform() {
      return transform;
    },
    setTransform,
    resize(next) {
      size = next;
      setCssSize();
      renderNow();
    },
    setOptions(next) {
      const wasReadOnly = isReadOnly();
      const lastCursor = shownCursor;
      options = { ...options, ...next };
      if (open && isReadOnly() && !wasReadOnly) doc.cancelGesture();
      updateCursor(true);
      updateTouchAction();
      // (after the cursor, which a text layer takes over)
      if (isReadOnly() !== wasReadOnly || shownCursor !== lastCursor) canvas.dispatchEvent(new Event(VIEW_CHANGE));
      requestRender();
    },
    toPage: (client) => toPageBy(place(), client),
    toClient({ x, y }) {
      const { zoomX, zoomY, left, top } = place();
      const { scale, offset } = transform;
      return { x: (x * scale + offset.x) * zoomX + left, y: (y * scale + offset.y) * zoomY + top };
    },
    requestRender,
    renderNow,
    destroy() {
      if (isDestroyed) return;
      if (open) doc.cancelGesture();
      isDestroyed = true;
      press = null;
      keepEditorFocus = false;
      win.cancelAnimationFrame(frame);
      listeners.abort();
      for (const off of unsubscribe) off?.();
      // (in reverse: where a prefixed property is the same one, the host's value comes last)
      for (const [name, value] of [...hostStyle].reverse()) canvas.style.setProperty(name, value);
    },
  };
}
