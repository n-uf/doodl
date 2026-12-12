// @vitest-environment jsdom
/**
 * Engine stage 4 (ruling 13.2, "listener order"): the page view takes develop's
 * input module as it is.
 *
 * - The mouse comes through mouse events (canvas `mousedown`, window `mouseup`);
 *   a `pointerdown` alone starts nothing for a mouse.
 * - Touch and pen come through pointer events, primary pointer only, and only
 *   with `touch` on. `touch: false` attaches no pointer listener and sets no
 *   `touch-action`, on the canvas or on the text layer.
 * - A capture-phase `mousedown` of a host on the canvas runs before the view's
 *   press (doodl-notes' tool switch and select-on-press): its `setTool` is the
 *   tool of that very press.
 *
 * The page-aware view heard `pointerdown` for every pointer type; that is not
 * ported. `facade-parity/notes-listener-order.test.ts` pins the same order for
 * `createDoodl` and stays green.
 */

import { describe, expect, it, vi } from "vitest";
import type { RectShape } from "../shapes/rect/types";
import {
  addView,
  click,
  createCanvas,
  down,
  drag,
  mountView,
  move,
  pointerEvent,
  rect,
  touchDrag,
  up,
  useViewRig,
} from "./page-view-harness";
import { createAnnotationDocument } from "../document/annotation-document";
import { createPageView } from "../page-view";

useViewRig();

/** Record every listener a canvas and the window get while `run` builds a view. */
function listenersAdded(run: () => void): { canvas: string[]; window: string[] } {
  const proto = EventTarget.prototype;
  const original = proto.addEventListener;
  const log: { canvas: string[]; window: string[] } = { canvas: [], window: [] };
  const spy = vi
    .spyOn(proto, "addEventListener")
    .mockImplementation(function (this: EventTarget, type: string, ...rest: unknown[]) {
      if (this instanceof HTMLCanvasElement) log.canvas.push(type);
      else if (this === window) log.window.push(type);
      return (original as (...a: unknown[]) => void).call(this, type, ...rest);
    } as typeof proto.addEventListener);
  try {
    run();
  } finally {
    spy.mockRestore();
  }
  return log;
}

describe("the mouse comes through mouse events", () => {
  it("a draw is made by mousedown, mousemove and mouseup; a pointerdown alone starts nothing", () => {
    const { doc, canvas } = mountView({ doc: { tool: "rect" } });
    canvas.dispatchEvent(pointerEvent("pointerdown", 10, 10, { kind: "mouse" }));
    window.dispatchEvent(pointerEvent("pointermove", 60, 40, { kind: "mouse" }));
    window.dispatchEvent(pointerEvent("pointerup", 60, 40, { kind: "mouse" }));
    expect(doc.gesture).toBeNull();
    expect(doc.getPageShapes("p")).toHaveLength(0);

    drag(canvas, [10, 10], [60, 40]);
    expect(doc.getPageShapes("p")).toHaveLength(1);
  });

  it("the press listens on the canvas and the release on the window", () => {
    const { doc, canvas } = mountView({ doc: { tool: "rect" } });
    down(canvas, 10, 10);
    move(60, 40);
    // a mouseup that lands on the canvas bubbles to the window: that is the one the view hears
    canvas.dispatchEvent(new MouseEvent("mouseup", { clientX: 60, clientY: 40, bubbles: true }));
    expect(doc.getPageShapes("p")).toHaveLength(1);
  });

  it("only the primary button draws", () => {
    const { doc, canvas } = mountView({ doc: { tool: "rect" } });
    drag(canvas, [10, 10], [60, 40], 4, { button: 2 });
    expect(doc.getPageShapes("p")).toHaveLength(0);
  });
});

describe("touch: false attaches no pointer listener and sets no touch-action", () => {
  it("no pointer or touch listener on the canvas or the window, no touch-action", () => {
    const doc = createAnnotationDocument();
    const added = listenersAdded(() => {
      const { canvas } = addView(doc, "p", { touch: false });
      expect(canvas.style.touchAction).toBeFalsy(); // (jsdom: unset reads undefined)
    });
    for (const type of [...added.canvas, ...added.window]) {
      expect(type, "a pointer or touch listener").not.toMatch(/^(pointer|touch)/);
    }
    expect(added.canvas).toContain("mousedown");
  });

  it("no touch-action follows the tool or readOnly either, and a touch does nothing", () => {
    const { doc, canvas } = mountView({ view: { touch: false }, doc: { tool: "rect" } });
    doc.setTool("select");
    doc.setReadOnly(true);
    expect(canvas.style.touchAction).toBeFalsy();
    doc.setReadOnly(false);
    doc.setTool("rect");
    touchDrag(canvas, [10, 10], [60, 40]);
    expect(doc.getPageShapes("p")).toHaveLength(0);
  });

  it("the canvas's own touch-action stays as the host set it", () => {
    const doc = createAnnotationDocument();
    const canvas = createCanvas(200, 100);
    canvas.style.touchAction = "pan-y";
    const view = createPageView(doc, "p", canvas, { touch: false });
    view.destroy();
    expect(canvas.style.touchAction).toBe("pan-y");
    doc.setTool("rect");
    expect(canvas.style.touchAction).toBe("pan-y");
  });

  it("the text layer gets no touch-action either (the selection driver follows the same option)", () => {
    const layer = document.createElement("div");
    document.body.appendChild(layer);
    const { doc } = mountView({ view: { touch: false, textLayer: layer } });
    doc.setTool("text-highlight");
    expect(layer.style.touchAction).toBeFalsy();
  });

  it("with touch on (the default) the text layer takes touch-action none while a text tool is on", () => {
    const layer = document.createElement("div");
    document.body.appendChild(layer);
    const { doc } = mountView({ view: { textLayer: layer } });
    doc.setTool("text-highlight");
    expect(layer.style.touchAction).toBe("none");
    doc.setTool("select");
    expect(layer.style.touchAction).not.toBe("none");
  });
});

describe("touch and pen come through pointer events, when touch is on", () => {
  for (const kind of ["touch", "pen"] as const) {
    it(`${kind} drag with the rect tool makes one mark and one undo step`, () => {
      const { doc, canvas } = mountView({ doc: { tool: "rect" } });
      touchDrag(canvas, [50, 20], [150, 80], kind);
      expect(doc.getPageShapes("p")).toHaveLength(1);
      expect(doc.undoCount).toBe(1);
      expect(doc.gesture).toBeNull();
    });
  }

  it("the mouse events the browser sends after a touch add nothing", () => {
    const { doc, canvas } = mountView({ doc: { tool: "rect" } });
    touchDrag(canvas, [50, 20], [150, 80]);
    down(canvas, 50, 20);
    move(150, 80);
    up(150, 80);
    expect(doc.getPageShapes("p")).toHaveLength(1);
    expect(doc.undoCount).toBe(1);
  });

  it("only the primary pointer draws: a second finger does nothing", () => {
    const { doc, canvas } = mountView({ doc: { tool: "rect" } });
    canvas.dispatchEvent(pointerEvent("pointerdown", 10, 10, { id: 1 }));
    canvas.dispatchEvent(pointerEvent("pointerdown", 100, 60, { id: 2, primary: false }));
    window.dispatchEvent(pointerEvent("pointermove", 150, 90, { id: 2, primary: false }));
    window.dispatchEvent(pointerEvent("pointermove", 60, 40, { id: 1 }));
    window.dispatchEvent(pointerEvent("pointerup", 150, 90, { id: 2, primary: false }));
    window.dispatchEvent(pointerEvent("pointerup", 60, 40, { id: 1 }));
    const shapes = doc.getPageShapes("p");
    expect(shapes).toHaveLength(1);
    expect(shapes[0]).toMatchObject({ x: 10, y: 10, width: 50, height: 30 });
  });

  it("the canvas's touch-action follows the tool: none for a draw tool, scrolling with Select and readOnly", () => {
    const { doc, canvas } = mountView({ doc: { tool: "rect" } });
    expect(canvas.style.touchAction).toBe("none");
    doc.setTool("select");
    expect(canvas.style.touchAction).toBe("pan-x pan-y pinch-zoom");
    doc.setTool("ellipse");
    expect(canvas.style.touchAction).toBe("none");
    doc.setReadOnly(true);
    expect(canvas.style.touchAction).toBe("pan-x pan-y pinch-zoom");
  });

  it("destroying the view clears the touch-action it set", () => {
    const { view, canvas } = mountView();
    expect(canvas.style.touchAction).not.toBe("");
    view.destroy();
    expect(canvas.style.touchAction).toBe("");
  });

  it("a finger on empty page space with Select is left to the browser (a scroll); a tap on a mark selects it", () => {
    const { doc, canvas } = mountView();
    doc.setPageShapes("p", [rect("a", 10, 10, 30, 30)]);
    // a swipe over bare paper: nothing is selected, nothing moves
    touchDrag(canvas, [150, 20], [150, 90]);
    expect(doc.getSelection().ids).toEqual([]);
    // a tap on a mark selects it
    canvas.dispatchEvent(pointerEvent("pointerdown", 20, 20));
    window.dispatchEvent(pointerEvent("pointerup", 20, 20));
    expect(doc.getSelection().ids).toEqual(["a"]);
    // and the selected mark is then dragged by a finger
    touchDrag(canvas, [20, 20], [80, 20]);
    expect((doc.getPageShapes("p")[0] as RectShape).x).toBeCloseTo(70, 5);
  });

  it("the browser taking the touch (pointercancel) drops the draw: nothing is recorded", () => {
    const { doc, canvas } = mountView({ doc: { tool: "rect" } });
    canvas.dispatchEvent(pointerEvent("pointerdown", 10, 10));
    window.dispatchEvent(pointerEvent("pointermove", 60, 40));
    window.dispatchEvent(pointerEvent("pointercancel", 60, 40));
    expect(doc.getPageShapes("p")).toHaveLength(0);
    expect(doc.gesture).toBeNull();
    expect(doc.canUndo()).toBe(false);
  });

  it("a touch the browser cancels during an open polygon keeps the polygon without that touch's vertex: the next taps go on and close it", () => {
    const { doc, canvas } = mountView({ doc: { tool: "polygon" }, size: { width: 200, height: 120 } });
    const tap = (x: number, y: number): void => {
      canvas.dispatchEvent(pointerEvent("pointerdown", x, y));
      window.dispatchEvent(pointerEvent("pointerup", x, y));
    };
    tap(20, 20);
    tap(120, 20);
    // the third touch begins, then the browser takes it (a scroll): its vertex goes, the two before stay
    canvas.dispatchEvent(pointerEvent("pointerdown", 160, 100));
    window.dispatchEvent(pointerEvent("pointercancel", 160, 100));
    expect(doc.gesture?.multiClick).toBe(true);
    expect(doc.getPageShapes("p")).toHaveLength(0);
    // the next taps go on from the two before it: a third and a fourth vertex leave the polygon open (a touch
    // sends no move, so the view moves the cursor to each tap; the base controller left it on the first
    // click, which closed the polygon on its third tap wherever it landed)
    tap(120, 90);
    expect(doc.gesture?.multiClick).toBe(true);
    expect(doc.getPageShapes("p")).toHaveLength(0);
    tap(20, 90);
    expect(doc.gesture?.multiClick).toBe(true);
    expect(doc.getPageShapes("p")).toHaveLength(0);
    // a tap on the first vertex closes it, and adds no vertex of its own
    tap(22, 22);
    expect(doc.gesture).toBeNull();
    const shapes = doc.getPageShapes("p");
    expect(shapes).toHaveLength(1);
    expect((shapes[0] as unknown as { points: unknown[] }).points).toEqual([
      { x: 20, y: 20 },
      { x: 120, y: 20 },
      { x: 120, y: 90 },
      { x: 20, y: 90 },
    ]);
  });

  it("an undo of a touch polygon's tap leaves the preview ending at the last kept tap, not at the removed one", () => {
    const { doc, view, canvas } = mountView({ doc: { tool: "polygon" }, size: { width: 200, height: 120 } });
    const tap = (x: number, y: number): void => {
      canvas.dispatchEvent(pointerEvent("pointerdown", x, y));
      window.dispatchEvent(pointerEvent("pointerup", x, y));
    };
    const pts = (): Array<{ x: number; y: number }> =>
      ((view as unknown as { _preview: { points: Array<{ x: number; y: number }> } | null })._preview?.points ?? []);
    tap(20, 20);
    tap(120, 20);
    tap(120, 90);
    expect(pts().some((p) => p.x === 120 && p.y === 90)).toBe(true);
    expect(doc.undo()).toBe(true); // takes back the third tap
    expect(pts().some((p) => p.x === 120 && p.y === 90)).toBe(false);
    expect(pts().at(-1)).toEqual({ x: 120, y: 20 });
  });

  it("the same on a second undo in a row, and when the finger slid a pixel during each tap", () => {
    const { doc, view, canvas } = mountView({ doc: { tool: "polygon" }, size: { width: 200, height: 120 } });
    const pts = (): Array<{ x: number; y: number }> =>
      ((view as unknown as { _preview: { points: Array<{ x: number; y: number }> } | null })._preview?.points ?? []);
    const tap = (x: number, y: number): void => {
      canvas.dispatchEvent(pointerEvent("pointerdown", x, y));
      window.dispatchEvent(pointerEvent("pointermove", x + 1, y + 1)); // real fingers slide a little
      window.dispatchEvent(pointerEvent("pointerup", x + 1, y + 1));
    };
    tap(20, 20);
    tap(120, 20);
    tap(120, 90);
    tap(20, 90);
    expect(doc.undo()).toBe(true);
    expect(pts().at(-1)).toEqual({ x: 120, y: 90 });
    expect(doc.undo()).toBe(true);
    expect(pts().at(-1)).toEqual({ x: 120, y: 20 });
    expect(pts().some((p) => p.x >= 119 && p.y >= 89)).toBe(false);
  });

  it("an undo of a mouse polygon's click keeps the preview going to the resting pointer", () => {
    const { doc, view, canvas } = mountView({ doc: { tool: "polygon" }, size: { width: 200, height: 120 } });
    const pts = (): Array<{ x: number; y: number }> =>
      ((view as unknown as { _preview: { points: Array<{ x: number; y: number }> } | null })._preview?.points ?? []);
    for (const [x, y] of [[20, 20], [120, 20], [120, 90]] as const) {
      canvas.dispatchEvent(new MouseEvent("mousemove", { clientX: x, clientY: y, bubbles: true }));
      canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: x, clientY: y, bubbles: true, button: 0 }));
      window.dispatchEvent(new MouseEvent("mouseup", { clientX: x, clientY: y, bubbles: true, button: 0 }));
    }
    expect(doc.undo()).toBe(true);
    expect(pts().at(-1)).toEqual({ x: 120, y: 90 });
  });

  it("a touch polygon does not close on its third tap; a tap near its first vertex closes it", () => {
    const { doc, canvas } = mountView({ doc: { tool: "polygon" }, size: { width: 200, height: 120 } });
    const tap = (x: number, y: number): void => {
      canvas.dispatchEvent(pointerEvent("pointerdown", x, y));
      window.dispatchEvent(pointerEvent("pointerup", x, y));
    };
    tap(20, 20);
    tap(120, 20);
    tap(120, 90);
    expect(doc.getPageShapes("p")).toHaveLength(0);
    expect(doc.gesture?.multiClick).toBe(true);
    tap(21, 21);
    expect(doc.gesture).toBeNull();
    const shapes = doc.getPageShapes("p");
    expect(shapes).toHaveLength(1);
    expect((shapes[0] as unknown as { points: unknown[] }).points).toEqual([
      { x: 20, y: 20 },
      { x: 120, y: 20 },
      { x: 120, y: 90 },
    ]);
  });

  it("a touch the browser cancels on the first click of a polygon drops it: nothing is under way", () => {
    const { doc, canvas } = mountView({ doc: { tool: "polygon" }, size: { width: 200, height: 120 } });
    canvas.dispatchEvent(pointerEvent("pointerdown", 20, 20));
    window.dispatchEvent(pointerEvent("pointercancel", 20, 20));
    expect(doc.gesture).toBeNull();
    expect(doc.getPageShapes("p")).toHaveLength(0);
    expect(doc.canUndo()).toBe(false);
  });
});

describe("a host's capture-phase mousedown runs before the view's press (doodl-notes' order)", () => {
  it("a tool set there is the tool of this very press", () => {
    const { doc, canvas } = mountView({ doc: { tool: "select" } });
    canvas.addEventListener("mousedown", () => doc.setTool("rect"), true);
    down(canvas, 50, 20);
    move(150, 70);
    up(150, 70);
    expect(doc.getPageShapes("p")).toHaveLength(1);
    expect(doc.getPageShapes("p")[0]).toMatchObject({ type: "rect", x: 50, y: 20, width: 100, height: 50 });
  });

  it("a selection made there is the selection of this press: it selects, then moves", () => {
    const { doc, canvas } = mountView();
    doc.setPageShapes("p", [rect("a", 10, 10, 60, 40)]);
    canvas.addEventListener("mousedown", () => doc.select(["a"]), true);
    down(canvas, 30, 30);
    move(60, 50);
    up(60, 50);
    expect(doc.getPageShapes("p")[0]).toMatchObject({ x: 40, y: 30 });
  });

  it("preventDefault there does not stop the view", () => {
    const { doc, canvas } = mountView({ doc: { tool: "rect" } });
    canvas.addEventListener("mousedown", (e) => e.preventDefault(), true);
    drag(canvas, [10, 10], [60, 40]);
    expect(doc.getPageShapes("p")).toHaveLength(1);
  });

  it("a window mouseup added by a late bubble mousedown on the canvas runs after the view's", () => {
    const { doc, canvas } = mountView({ doc: { tool: "rect" } });
    const seen: number[] = [];
    const onUp = (): void => {
      seen.push(doc.getPageShapes("p").length);
      window.removeEventListener("mouseup", onUp);
    };
    canvas.addEventListener("mousedown", () => window.addEventListener("mouseup", onUp));
    down(canvas, 10, 10);
    move(60, 40);
    up(60, 40);
    expect(seen).toEqual([1]);
  });

  it("the press is read on mousedown: a tap on a mark selects it by a click event stream", () => {
    const { doc, canvas } = mountView();
    doc.setPageShapes("p", [rect("a", 10, 10, 30, 30)]);
    click(canvas, 20, 20);
    expect(doc.getSelection().ids).toEqual(["a"]);
  });
});
