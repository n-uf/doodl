/**
 * The draw session: one viewport-fixed canvas with a core instance that lives
 * only while someone is drawing. The overlay creates it when draw mode starts
 * and destroys it once a mark is made (so the core's window key listener is gone
 * before the comment field opens).
 *
 * One note is one mark: an oval, a box or a pen stroke. The stroke that ends is the mark: `onDone` is called at
 * once, and the comment box opens. The tool and the colour chosen in the bar are kept by the overlay (`prefs()`)
 * for the next note.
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

import { createDoodl, getShapeBounds, transformShape } from "@n-uf/doodl";
import type { DrawShape, DrawTool, Doodl, ShapeStyle } from "@n-uf/doodl";
import { el } from "./dom";
import { DEFAULT_COLOR, swatches } from "./palette";
import { scrollersAt, scrolls } from "./scroll";
import { ESCAPE_KEY, action } from "./ui";

export const STROKE_CANCELLED = "Stroke cancelled: the page scrolled";

/** The tools, each with the key that picks it while drawing. */
const TOOLS: { tool: DrawTool; label: string; key: string }[] = [
  { tool: "freehand", label: "Pen", key: "p" },
  { tool: "ellipse", label: "Oval", key: "o" },
  { tool: "rect", label: "Box", key: "b" },
];

/** A plain outline: marks must not hide the page content they point at. */
export const MARK_STYLE: ShapeStyle = {
  fill: "none",
  stroke: DEFAULT_COLOR,
  strokeWidth: 3,
  strokeOpacity: 1,
  blendMode: "normal",
};

/** What the bar had chosen: kept for the next note. */
export interface DrawPrefs {
  tool: DrawTool;
  color: string;
}

export interface DrawSessionOptions {
  doc: Document;
  /** Where the canvas and the toolbar go: the overlay's shadow root. */
  root: ShadowRoot;
  /** The tool and the colour the bar starts with (default: the pen, red). */
  prefs?: DrawPrefs;
  /** A mark was drawn: the note is made. */
  onDone(): void;
  /** The "Cancel" button. (Escape is read by the overlay's own key listener.) */
  onCancel(): void;
}

export interface DrawSession {
  readonly canvas: HTMLCanvasElement;
  /** The tool and the colour now chosen. */
  prefs(): DrawPrefs;
  /** Pick a tool by its key (`p`, `o`, `b`). False when the key is none of them. */
  pick(key: string): boolean;
  /** The mark in viewport px, after any pending scroll shift is applied. */
  shapes(): DrawShape[];
  /** The canvas's logical size: the viewport. */
  size(): { width: number; height: number };
  /** A short line in the toolbar; it clears itself. */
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

  const chosen: DrawPrefs = { tool: "freehand", color: DEFAULT_COLOR, ...options.prefs };
  const doodl: Doodl = createDoodl(canvas, {
    initialTool: chosen.tool,
    initialStyle: { ...MARK_STYLE, stroke: chosen.color },
    boundsPolicy: "allow",
  });
  doodl.setDimensions(width, height);

  // ── Toolbar: the tools, the colours, and the way out ──
  const choose = (tool: DrawTool): void => {
    doodl.setTool(tool);
    chosen.tool = tool;
    for (const button of toolButtons) button.setAttribute("aria-pressed", String(button.dataset.tool === tool));
  };
  const toolButtons = TOOLS.map(({ tool, label, key }) => {
    const button = el<HTMLButtonElement>(doc, "button", {
      type: "button",
      textContent: label,
      title: `${label} (${key.toUpperCase()})`,
      onclick: () => choose(tool),
    });
    button.dataset.tool = tool;
    button.setAttribute("aria-pressed", String(tool === chosen.tool));
    return button;
  });
  const colors = swatches(doc, chosen.color, (color) => {
    chosen.color = color;
    doodl.setStyle({ stroke: color });
  });
  const cancel = action(doc, "Cancel", { kind: "quiet", hint: "Esc", keys: ESCAPE_KEY, onclick: () => options.onCancel() });
  cancel.dataset.action = "cancel";
  const status = el<HTMLSpanElement>(doc, "span", { className: "status" });
  status.setAttribute("role", "status");
  const bar = el<HTMLDivElement>(doc, "div", { className: "bar" }, ...toolButtons, colors, cancel, status);
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "Draw a note");
  root.append(bar);

  let statusTimer: ReturnType<typeof setTimeout> | undefined;
  const message = (text: string): void => {
    status.textContent = text;
    if (statusTimer !== undefined) clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      status.textContent = "";
    }, 4000);
  };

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

  const onScroll = (): void => {
    if (strokeActive || frame) return;
    frame = win.requestAnimationFrame(() => {
      frame = 0;
      if (!strokeActive) syncToScroll();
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
    win.removeEventListener("mouseup", onMouseUp, true);
    if (!started) return;
    // Wait one task: the core finishes the stroke in its own mouse-up listener.
    setTimeout(() => {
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
      // One note is one mark: the stroke that ended is it.
      if (doodl.getAllShapes().length > 0) options.onDone();
    }, 0);
  };
  function onMouseUp(): void {
    finishStroke();
  }

  const onMouseDown = (event: MouseEvent): void => {
    if (event.button !== 0 || strokeActive) return;
    // A mark that could not be made a note (nothing of it inside the window) does not stay to join the next one.
    if (doodl.getAllShapes().length > 0) doodl.setShapes([]);
    syncToScroll();
    strokeActive = true;
    stroke = { scroll: { x: win.scrollX, y: win.scrollY }, before: doodl.getAllShapes() };
    win.addEventListener("mouseup", onMouseUp, true);
  };
  canvas.addEventListener("mousedown", onMouseDown, true);

  const onResize = (): void => {
    const next = viewportSize(doc);
    doodl.setDimensions(next.width, next.height);
  };
  win.addEventListener("resize", onResize, { passive: true });

  return {
    canvas,
    prefs: () => ({ ...chosen }),
    pick(key) {
      const found = TOOLS.find((entry) => entry.key === key.toLowerCase());
      if (found) choose(found.tool);
      return found !== undefined;
    },
    shapes() {
      syncToScroll();
      return doodl.getShapes();
    },
    size: () => doodl.getDimensions(),
    message,
    destroy() {
      destroyed = true;
      if (statusTimer !== undefined) clearTimeout(statusTimer);
      if (frame) win.cancelAnimationFrame(frame);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("mousedown", onMouseDown, true);
      win.removeEventListener("mouseup", onMouseUp, true);
      win.removeEventListener("scroll", onScroll, true);
      win.removeEventListener("resize", onResize);
      doodl.destroy();
      canvas.remove();
      bar.remove();
    },
  };
}
