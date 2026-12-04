/**
 * The draw session: one viewport-fixed canvas with a core instance that lives
 * only while someone is drawing. The overlay creates it when draw mode starts
 * and destroys it on commit (so the core's window key listener is gone before
 * the comment field opens).
 *
 * Marks are kept in viewport px. The three rules for a page that scrolls:
 *
 * 1. During a stroke the wheel does not scroll: a non-passive `wheel`
 *    listener exists only between mouse-down and mouse-up.
 * 2. If the page scrolled anyway (keys, momentum, a script), the stroke is
 *    cancelled on mouse-up with a short line. A stroke never mixes frames.
 * 3. Between strokes, the marks follow the page: on scroll, at most once a
 *    frame, every mark is shifted by the scroll delta, so it stays over its
 *    content and converts exactly on commit. The shift goes through
 *    `setShapes`, with `boundsPolicy: "allow"` (marks that scrolled off screen
 *    must not be pulled back to the edge) and `clearHistory()` after each
 *    shift (undo snapshots are absolute, so they would "unshift" the marks).
 *    So undo works within one scroll position: a stated v1 limit.
 */

import { createDoodl, transformShape } from "@n-uf/doodl";
import type { DrawShape, DrawTool, Doodl, ShapeStyle } from "@n-uf/doodl";

export const STROKE_CANCELLED = "Stroke cancelled: the page scrolled";

const TOOLS: { tool: DrawTool; label: string }[] = [
  { tool: "freehand", label: "Pen" },
  { tool: "ellipse", label: "Oval" },
  { tool: "rect", label: "Box" },
];

/** A plain outline: marks must not hide the page content they point at. */
export const MARK_STYLE: ShapeStyle = {
  fill: "none",
  stroke: "#e5484d",
  strokeWidth: 3,
  strokeOpacity: 1,
  blendMode: "normal",
};

export interface DrawSessionOptions {
  doc: Document;
  /** Where the canvas and the toolbar go: the overlay's shadow root. */
  root: ShadowRoot;
  /** The "Save note" button or the Enter key. */
  onDone(): void;
  /** The "Cancel" button. (Escape is read by the overlay's own key listener.) */
  onCancel(): void;
}

export interface DrawSession {
  readonly canvas: HTMLCanvasElement;
  /** The marks in viewport px, after any pending scroll shift is applied. */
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

  const canvas = doc.createElement("canvas");
  canvas.className = "draw";
  const { width, height } = viewportSize(doc);
  canvas.width = width;
  canvas.height = height;
  root.append(canvas);

  const doodl: Doodl = createDoodl(canvas, {
    initialTool: "freehand",
    initialStyle: { ...MARK_STYLE },
    boundsPolicy: "allow",
  });
  doodl.setDimensions(width, height);

  // ── Toolbar ──
  const bar = doc.createElement("div");
  bar.className = "bar";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "Draw a note");
  const toolButtons = TOOLS.map(({ tool, label }) => {
    const button = doc.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.dataset.tool = tool;
    button.setAttribute("aria-pressed", String(tool === "freehand"));
    button.addEventListener("click", () => {
      doodl.setTool(tool);
      for (const other of toolButtons) other.setAttribute("aria-pressed", String(other === button));
    });
    return button;
  });
  const done = doc.createElement("button");
  done.type = "button";
  done.dataset.action = "done";
  done.textContent = "Save note";
  done.addEventListener("click", () => options.onDone());
  const cancel = doc.createElement("button");
  cancel.type = "button";
  cancel.dataset.action = "cancel";
  cancel.textContent = "Cancel";
  cancel.addEventListener("click", () => options.onCancel());
  const status = doc.createElement("span");
  status.className = "status";
  status.setAttribute("role", "status");
  bar.append(...toolButtons, done, cancel, status);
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
  /** The scroll position the marks are expressed in. */
  let framed = { x: win.scrollX, y: win.scrollY };
  let strokeActive = false;
  let destroyed = false;
  let frame = 0;

  const syncToScroll = (): void => {
    const dx = framed.x - win.scrollX;
    const dy = framed.y - win.scrollY;
    if (dx === 0 && dy === 0) return;
    framed = { x: win.scrollX, y: win.scrollY };
    const shapes = doodl.getAllShapes();
    if (shapes.length > 0) {
      doodl.setShapes(shapes.map((shape) => transformShape(shape, { x: dx, y: dy })));
      doodl.clearHistory();
    }
  };

  const onScroll = (): void => {
    if (strokeActive || frame) return;
    frame = win.requestAnimationFrame(() => {
      frame = 0;
      if (!strokeActive) syncToScroll();
    });
  };
  win.addEventListener("scroll", onScroll, { passive: true });

  // ── Scroll rules 1 and 2: strokes ──
  let stroke: { scroll: { x: number; y: number }; before: DrawShape[] } | null = null;

  const blockWheel = (event: Event): void => {
    event.preventDefault();
  };

  const finishStroke = (): void => {
    const started = stroke;
    stroke = null;
    canvas.removeEventListener("wheel", blockWheel);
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
    }, 0);
  };
  function onMouseUp(): void {
    finishStroke();
  }

  const onMouseDown = (event: MouseEvent): void => {
    if (event.button !== 0 || strokeActive) return;
    syncToScroll();
    strokeActive = true;
    stroke = { scroll: { x: win.scrollX, y: win.scrollY }, before: doodl.getAllShapes() };
    // Non-passive, and only for the length of the stroke.
    canvas.addEventListener("wheel", blockWheel, { passive: false });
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
      canvas.removeEventListener("wheel", blockWheel);
      canvas.removeEventListener("mousedown", onMouseDown, true);
      win.removeEventListener("mouseup", onMouseUp, true);
      win.removeEventListener("scroll", onScroll);
      win.removeEventListener("resize", onResize);
      doodl.destroy();
      canvas.remove();
      bar.remove();
    },
  };
}
