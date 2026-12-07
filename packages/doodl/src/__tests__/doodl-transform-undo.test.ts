// @vitest-environment jsdom
/**
 * Moving or resizing selected shapes with the Select tool is one undo step per
 * completed drag: none while dragging, none for a click, none for a cancel.
 * Real mouse events through the real drivers; jsdom has no canvas, so the 2D
 * context is a no-op proxy and the render loop is stubbed out.
 */

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Doodl } from "../doodl";
import { registerBuiltinShapes } from "../shapes/register-builtins";

const W = 400;
const H = 300;

function fakeContext(): CanvasRenderingContext2D {
  const fns = new Map<string, unknown>();
  return new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === "getTransform") return () => ({ a: 1, d: 1 });
        if (prop === "measureText") return () => ({ width: 0 });
        if (!fns.has(prop)) fns.set(prop, () => undefined);
        return fns.get(prop);
      },
      set: () => true,
    }
  ) as unknown as CanvasRenderingContext2D;
}

function createCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  canvas.getContext = (() => fakeContext()) as unknown as typeof canvas.getContext;
  canvas.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: W, bottom: H, width: W, height: H, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  document.body.appendChild(canvas);
  return canvas;
}

function press(key: string, init: KeyboardEventInit = {}): boolean {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  document.body.dispatchEvent(event);
  return event.defaultPrevented;
}

type Rect = { x: number; y: number; width: number; height: number };

const instances: Doodl[] = [];

beforeEach(() => {
  registerBuiltinShapes();
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
});

afterEach(() => {
  for (const d of instances.splice(0)) d.destroy();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

/** Select tool, rects "a" (50,50 100x80) and "b" (200,50 60x60), nothing in history. */
function setup(): { doodl: Doodl; canvas: HTMLCanvasElement } {
  const canvas = createCanvas();
  const doodl = new Doodl(canvas, { initialTool: "select" });
  instances.push(doodl);
  const style = doodl.getStyle();
  doodl.addShape({ id: "a", type: "rect", x: 50, y: 50, width: 100, height: 80, style } as never);
  doodl.addShape({ id: "b", type: "rect", x: 200, y: 50, width: 60, height: 60, style } as never);
  doodl.clearHistory();
  return { doodl, canvas };
}

const rect = (doodl: Doodl, id: string): Rect =>
  doodl.getAllShapes().find((s) => s.id === id) as unknown as Rect;

const down = (canvas: HTMLCanvasElement, x: number, y: number): void => {
  canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: x, clientY: y, bubbles: true }));
};
const move = (x: number, y: number): void => {
  window.dispatchEvent(new MouseEvent("mousemove", { clientX: x, clientY: y }));
};
const up = (x: number, y: number): void => {
  window.dispatchEvent(new MouseEvent("mouseup", { clientX: x, clientY: y }));
};

/** pointer down at (x0,y0), two moves, up at (x1,y1) */
function drag(canvas: HTMLCanvasElement, x0: number, y0: number, x1: number, y1: number): void {
  down(canvas, x0, y0);
  move((x0 + x1) / 2, (y0 + y1) / 2);
  move(x1, y1);
  up(x1, y1);
}

describe("a drag with the Select tool is one undo step", () => {
  test("moving one shape: one step, undo puts it back, redo moves it again", () => {
    const { doodl, canvas } = setup();
    doodl.select(["a"]);

    drag(canvas, 100, 90, 130, 120); // inside "a", away from the handles
    expect(rect(doodl, "a")).toMatchObject({ x: 80, y: 80, width: 100, height: 80 });

    expect(doodl.canUndo()).toBe(true);
    expect(doodl.undo()).toBe(true);
    expect(rect(doodl, "a")).toMatchObject({ x: 50, y: 50, width: 100, height: 80 });
    // exactly one step: the history is empty again
    expect(doodl.canUndo()).toBe(false);

    expect(doodl.redo()).toBe(true);
    expect(rect(doodl, "a")).toMatchObject({ x: 80, y: 80, width: 100, height: 80 });
    expect(doodl.canRedo()).toBe(false);
  });

  test("resizing from a handle: one step", () => {
    const { doodl, canvas } = setup();
    doodl.select(["a"]);

    drag(canvas, 150, 130, 190, 160); // bottom-right handle
    const resized = rect(doodl, "a");
    expect(resized.width).toBeGreaterThan(100);
    expect(resized.height).toBeGreaterThan(80);

    expect(doodl.undo()).toBe(true);
    expect(rect(doodl, "a")).toMatchObject({ x: 50, y: 50, width: 100, height: 80 });
    expect(doodl.canUndo()).toBe(false);

    expect(doodl.redo()).toBe(true);
    expect(rect(doodl, "a")).toMatchObject(resized);
  });

  test("moving several selected shapes: one step restores them all", () => {
    const { doodl, canvas } = setup();
    doodl.select(["a", "b"]);

    drag(canvas, 100, 90, 130, 120);
    expect(rect(doodl, "a")).toMatchObject({ x: 80, y: 80 });
    expect(rect(doodl, "b")).toMatchObject({ x: 230, y: 80 });

    expect(doodl.undo()).toBe(true);
    expect(rect(doodl, "a")).toMatchObject({ x: 50, y: 50 });
    expect(rect(doodl, "b")).toMatchObject({ x: 200, y: 50 });
    expect(doodl.canUndo()).toBe(false);
  });

  test("resizing several selected shapes: one step restores them all", () => {
    const { doodl, canvas } = setup();
    doodl.select(["a", "b"]);

    // selection bounds are (50,50)-(260,130): bottom-right handle at (260,130)
    drag(canvas, 260, 130, 300, 160);
    expect(rect(doodl, "b").width).toBeGreaterThan(60);

    expect(doodl.undo()).toBe(true);
    expect(rect(doodl, "a")).toMatchObject({ x: 50, y: 50, width: 100, height: 80 });
    expect(rect(doodl, "b")).toMatchObject({ x: 200, y: 50, width: 60, height: 60 });
    expect(doodl.canUndo()).toBe(false);
  });

  test("two drags are two steps, undone one at a time", () => {
    const { doodl, canvas } = setup();
    doodl.select(["a"]);

    drag(canvas, 100, 90, 130, 120);
    drag(canvas, 130, 120, 160, 150);
    expect(rect(doodl, "a")).toMatchObject({ x: 110, y: 110 });

    doodl.undo();
    expect(rect(doodl, "a")).toMatchObject({ x: 80, y: 80 });
    doodl.undo();
    expect(rect(doodl, "a")).toMatchObject({ x: 50, y: 50 });
    expect(doodl.canUndo()).toBe(false);
  });

  test("Ctrl+Z after a drag undoes it", () => {
    const { doodl, canvas } = setup();
    doodl.select(["a"]);
    drag(canvas, 100, 90, 130, 120);

    expect(press("z", { ctrlKey: true })).toBe(true);
    expect(rect(doodl, "a")).toMatchObject({ x: 50, y: 50 });
  });
});

describe("no undo step unless a drag changed something", () => {
  test("no step while the pointer is still down", () => {
    const { doodl, canvas } = setup();
    doodl.select(["a"]);

    down(canvas, 100, 90);
    move(115, 105);
    move(130, 120);
    expect(rect(doodl, "a")).toMatchObject({ x: 80, y: 80 });
    expect(doodl.canUndo()).toBe(false);

    up(130, 120);
    expect(doodl.canUndo()).toBe(true);
  });

  test("a click on a selected shape without movement adds no step", () => {
    const { doodl, canvas } = setup();
    doodl.select(["a"]);

    down(canvas, 100, 90);
    up(100, 90);

    expect(doodl.canUndo()).toBe(false);
    // so Ctrl+Z is left to the page
    expect(press("z", { ctrlKey: true })).toBe(false);
  });

  test("selecting and deselecting by click add no step", () => {
    const { doodl, canvas } = setup();
    down(canvas, 100, 90); // selects "a"
    up(100, 90);
    expect(doodl.getSelectedIds()).toEqual(["a"]);
    down(canvas, 300, 250); // empty area: deselects
    up(300, 250);
    expect(doodl.getSelectedIds()).toEqual([]);
    expect(doodl.canUndo()).toBe(false);
  });

  test("Escape during a drag puts the shapes back and adds no step", () => {
    const { doodl, canvas } = setup();
    doodl.select(["a"]);

    down(canvas, 100, 90);
    move(130, 120);
    expect(rect(doodl, "a")).toMatchObject({ x: 80, y: 80 });

    expect(press("Escape")).toBe(true);
    expect(rect(doodl, "a")).toMatchObject({ x: 50, y: 50 });
    // the button released after a cancel does nothing
    up(130, 120);
    expect(rect(doodl, "a")).toMatchObject({ x: 50, y: 50 });
    expect(doodl.canUndo()).toBe(false);
  });

  test("a drag after a cancelled one is a step of its own", () => {
    const { doodl, canvas } = setup();
    doodl.select(["a"]);

    down(canvas, 100, 90);
    move(130, 120);
    press("Escape");
    up(130, 120);

    drag(canvas, 100, 90, 120, 100);
    expect(rect(doodl, "a")).toMatchObject({ x: 70, y: 60 });
    doodl.undo();
    expect(rect(doodl, "a")).toMatchObject({ x: 50, y: 50 });
    expect(doodl.canUndo()).toBe(false);
  });

  test("Ctrl+Z while the pointer is down is left to the page", () => {
    const { doodl, canvas } = setup();
    doodl.select(["a"]);
    drag(canvas, 100, 90, 130, 120);

    down(canvas, 100, 90);
    move(110, 100);
    expect(press("z", { ctrlKey: true })).toBe(false);
    expect(rect(doodl, "a")).toMatchObject({ x: 90, y: 90 });
    up(110, 100);

    // both drags are steps
    doodl.undo();
    expect(rect(doodl, "a")).toMatchObject({ x: 80, y: 80 });
    doodl.undo();
    expect(rect(doodl, "a")).toMatchObject({ x: 50, y: 50 });
  });

  test("dragging a polygon vertex in vertex edit mode is one step", () => {
    const { doodl, canvas } = setup();
    doodl.addShape({
      id: "p",
      type: "polygon",
      points: [
        { x: 50, y: 200 },
        { x: 150, y: 200 },
        { x: 100, y: 280 },
      ],
      style: doodl.getStyle(),
    } as never);
    doodl.clearHistory();
    doodl.select(["p"]);
    canvas.dispatchEvent(new MouseEvent("dblclick", { clientX: 100, clientY: 220, bubbles: true }));

    drag(canvas, 50, 200, 70, 215); // the first vertex
    const points = () => (doodl.getShapes().find((s) => s.id === "p") as unknown as { points: { x: number; y: number }[] }).points;
    expect(points()[0]).toEqual({ x: 70, y: 215 });
    expect(points()[1]).toEqual({ x: 150, y: 200 }); // only the vertex moved

    expect(doodl.undo()).toBe(true);
    expect(points()[0]).toEqual({ x: 50, y: 200 });
    expect(doodl.canUndo()).toBe(false);
  });

  test("a read-only instance: a drag moves nothing and adds no step", () => {
    const { doodl, canvas } = setup();
    doodl.select(["a"]);
    doodl.setReadOnly(true);

    drag(canvas, 100, 90, 130, 120);
    expect(rect(doodl, "a")).toMatchObject({ x: 50, y: 50 });
    doodl.setReadOnly(false);
    expect(doodl.canUndo()).toBe(false);
  });
});

describe("shapesChange is unchanged", () => {
  test("a drag with two moves emits one event per move and one at the end", () => {
    const { doodl, canvas } = setup();
    doodl.select(["a"]);
    const seen = vi.fn();
    doodl.on("shapesChange", seen);

    down(canvas, 100, 90);
    expect(seen).toHaveBeenCalledTimes(0);
    move(115, 105);
    move(130, 120);
    expect(seen).toHaveBeenCalledTimes(2);
    up(130, 120);
    expect(seen).toHaveBeenCalledTimes(3);
  });

  test("a click without movement changes nothing, so it emits nothing", () => {
    const { doodl, canvas } = setup();
    doodl.select(["a"]);
    const seen = vi.fn();
    doodl.on("shapesChange", seen);

    down(canvas, 100, 90);
    up(100, 90);
    expect(seen).not.toHaveBeenCalled();
  });

  test("a cancelled drag emits once, at the cancel", () => {
    const { doodl, canvas } = setup();
    doodl.select(["a"]);
    const seen = vi.fn();
    doodl.on("shapesChange", seen);

    down(canvas, 100, 90);
    move(130, 120);
    expect(seen).toHaveBeenCalledTimes(1);
    press("Escape");
    expect(seen).toHaveBeenCalledTimes(2);
    up(130, 120);
    expect(seen).toHaveBeenCalledTimes(2);
  });
});

describe("a drag that is interrupted", () => {
  test("setTool mid-drag puts the shapes back and adds no step", () => {
    const { doodl, canvas } = setup();
    doodl.select(["a"]);
    down(canvas, 100, 90);
    move(130, 120);

    doodl.setTool("rect");
    expect(rect(doodl, "a")).toMatchObject({ x: 50, y: 50 });
    up(130, 120);
    expect(rect(doodl, "a")).toMatchObject({ x: 50, y: 50 });
    expect(doodl.canUndo()).toBe(false);
  });

  test("setReadOnly mid-drag puts the shapes back and adds no step", () => {
    const { doodl, canvas } = setup();
    doodl.select(["a"]);
    down(canvas, 100, 90);
    move(130, 120);

    doodl.setReadOnly(true);
    expect(rect(doodl, "a")).toMatchObject({ x: 50, y: 50 });
    up(130, 120);
    doodl.setReadOnly(false);
    expect(rect(doodl, "a")).toMatchObject({ x: 50, y: 50 });
    expect(doodl.canUndo()).toBe(false);
  });

  test("a mouseup that never came: the next mousedown ends that drag as a step", () => {
    const { doodl, canvas } = setup();
    doodl.select(["a"]);
    down(canvas, 100, 90);
    move(130, 120); // the mouseup is lost
    expect(doodl.canUndo()).toBe(false); // refused while the pointer is down

    down(canvas, 130, 120);
    move(160, 150);
    up(160, 150);
    expect(rect(doodl, "a")).toMatchObject({ x: 110, y: 110 });

    expect(doodl.canUndo()).toBe(true);
    doodl.undo();
    expect(rect(doodl, "a")).toMatchObject({ x: 80, y: 80 });
    doodl.undo();
    expect(rect(doodl, "a")).toMatchObject({ x: 50, y: 50 });
    expect(doodl.canUndo()).toBe(false);
  });

  test("canUndo and canRedo are false while the pointer is down", () => {
    const { doodl, canvas } = setup();
    doodl.select(["a"]);
    drag(canvas, 100, 90, 130, 120);
    doodl.undo();
    expect(doodl.canRedo()).toBe(true);

    // TODAY: an undo clears the selection, so it is selected again here. Retires at stage 6: under the ruling
    // (section 8.1 "Undo", 13.1 Q6) undo restores the selection from before, so this line is a no-op, and the
    // test after this one says so.
    doodl.select(["a"]);
    down(canvas, 100, 90);
    move(110, 100);
    expect(doodl.canUndo()).toBe(false);
    expect(doodl.canRedo()).toBe(false);
    up(110, 100);
    expect(doodl.canUndo()).toBe(true);
  });

  // RULED (flips at stage 6): undoing a drag restores the selection from before it, redo the one after it.
  // Fails today on the first selection assertion: the undo clears the selection.
  test.fails("RULED (flips at stage 6): undo of a drag restores the selection from before it, redo brings it back", () => {
    const { doodl, canvas } = setup();
    doodl.select(["a"]);
    drag(canvas, 100, 90, 130, 120);
    doodl.select(["b"]);
    doodl.undo();
    expect(doodl.getSelectedIds()).toEqual(["a"]);
    doodl.select([]);
    doodl.redo();
    expect(doodl.getSelectedIds()).toEqual(["a"]);
  });

  test("Delete mid-drag: the drag so far and the delete are two steps, in order", () => {
    const { doodl, canvas } = setup();
    doodl.select(["a"]);
    down(canvas, 100, 90);
    move(130, 120);
    press("Delete");
    expect(doodl.getShapes().map((s) => s.id)).toEqual(["b"]);
    move(140, 130); // the shape is gone: nothing comes back
    up(140, 130);
    expect(doodl.getShapes().map((s) => s.id)).toEqual(["b"]);

    doodl.undo(); // the delete
    expect(rect(doodl, "a")).toMatchObject({ x: 80, y: 80 });
    doodl.undo(); // the drag
    expect(rect(doodl, "a")).toMatchObject({ x: 50, y: 50 });
    expect(doodl.canUndo()).toBe(false);
  });

  test("setShapes mid-drag (a host keeping the core in step): the drag goes on, the moves before it are their own step", () => {
    const { doodl, canvas } = setup();
    doodl.select(["a"]);
    down(canvas, 100, 90);
    move(130, 120);
    expect(rect(doodl, "a")).toMatchObject({ x: 80, y: 80 });

    doodl.setShapes(doodl.getAllShapes()); // same content, as a zoom or a find update does
    move(160, 150);
    expect(rect(doodl, "a")).toMatchObject({ x: 110, y: 110 });
    up(160, 150);
    expect(rect(doodl, "a")).toMatchObject({ x: 110, y: 110 });

    doodl.undo(); // the moves after the setShapes
    expect(rect(doodl, "a")).toMatchObject({ x: 80, y: 80 });
    doodl.undo(); // the moves before it
    expect(rect(doodl, "a")).toMatchObject({ x: 50, y: 50 });
    expect(doodl.canUndo()).toBe(false);
  });

  test("setShapes that drops the dragged shape mid-drag: the drag moves nothing more", () => {
    const { doodl, canvas } = setup();
    doodl.select(["a"]);
    down(canvas, 100, 90);
    move(130, 120);

    doodl.setShapes([
      { id: "n", type: "rect", x: 10, y: 10, width: 20, height: 20, style: doodl.getStyle() } as never,
    ]);
    move(150, 140);
    up(150, 140);

    expect(doodl.getShapes().map((s) => s.id)).toEqual(["n"]);
    expect(rect(doodl, "n")).toMatchObject({ x: 10, y: 10 });
  });

  test("a rect stroke survives a setShapes with the same content", () => {
    const { doodl, canvas } = setup();
    doodl.setTool("rect");
    down(canvas, 20, 200);
    move(60, 230);
    doodl.setShapes(doodl.getAllShapes());
    move(100, 260);
    up(100, 260);

    expect(doodl.getShapes()).toHaveLength(3);
    const drawn = doodl.getShapes()[2] as unknown as Rect;
    expect(drawn).toMatchObject({ x: 20, y: 200, width: 80, height: 60 });
  });

  test("a drag with the right button does nothing", () => {
    const { doodl, canvas } = setup();
    doodl.select(["a"]);
    canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 100, clientY: 90, button: 2, bubbles: true }));
    move(130, 120);
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: 130, clientY: 120, button: 2 }));

    expect(rect(doodl, "a")).toMatchObject({ x: 50, y: 50 });
    expect(doodl.canUndo()).toBe(false);
  });
});

describe("shapes that are not tracked", () => {
  test("dragging a transient shape adds no step and keeps the redo stack", () => {
    const { doodl, canvas } = setup();
    const style = doodl.getStyle();
    doodl.addShape({ id: "t", type: "rect", x: 50, y: 180, width: 80, height: 60, style, behavior: "transient" } as never);
    doodl.clearHistory();
    doodl.select(["a"]);
    drag(canvas, 100, 90, 130, 120);
    doodl.undo();
    expect(doodl.canRedo()).toBe(true);

    doodl.select(["t"]);
    drag(canvas, 90, 210, 120, 230);
    expect(rect(doodl, "t")).toMatchObject({ x: 80, y: 200 });
    expect(doodl.canUndo()).toBe(false);
    expect(doodl.canRedo()).toBe(true);
  });

  test("Escape puts a transient shape back too", () => {
    const { doodl, canvas } = setup();
    const style = doodl.getStyle();
    doodl.addShape({ id: "t", type: "rect", x: 50, y: 180, width: 80, height: 60, style, behavior: "transient" } as never);
    doodl.clearHistory();
    doodl.select(["t"]);

    down(canvas, 90, 210);
    move(120, 230);
    expect(rect(doodl, "t")).toMatchObject({ x: 80, y: 200 });
    press("Escape");
    expect(rect(doodl, "t")).toMatchObject({ x: 50, y: 180 });
    up(120, 230);
    expect(doodl.canUndo()).toBe(false);
  });

  test("a cancel keeps the order of the shapes", () => {
    const { doodl, canvas } = setup();
    doodl.select(["a"]);
    down(canvas, 100, 90);
    move(130, 120);
    press("Escape");
    expect(doodl.getAllShapes().map((s) => s.id)).toEqual(["a", "b"]);
  });
});

describe("polygon vertices", () => {
  test("deleting a vertex is one undo step", () => {
    const { doodl, canvas } = setup();
    doodl.addShape({
      id: "p",
      type: "polygon",
      points: [
        { x: 50, y: 200 },
        { x: 150, y: 200 },
        { x: 150, y: 280 },
        { x: 50, y: 280 },
      ],
      style: doodl.getStyle(),
    } as never);
    doodl.clearHistory();
    doodl.select(["p"]);
    canvas.dispatchEvent(new MouseEvent("dblclick", { clientX: 100, clientY: 220, bubbles: true }));
    canvas.dispatchEvent(new MouseEvent("mousemove", { clientX: 150, clientY: 200, bubbles: true })); // hover a vertex

    expect(press("Delete")).toBe(true);
    const count = () => (doodl.getShapes().find((s) => s.id === "p") as unknown as { points: unknown[] }).points.length;
    expect(count()).toBe(3);

    expect(doodl.undo()).toBe(true);
    expect(count()).toBe(4);
    expect(doodl.canUndo()).toBe(false);
  });
});
