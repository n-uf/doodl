// @vitest-environment jsdom
/**
 * Touch and pen drawing through the real drivers: what a finger or pen does on
 * each tool, the canvas's `touch-action` by tool and mode, and a cancelled
 * gesture (the browser took the touch for a scroll). jsdom has no PointerEvent:
 * a MouseEvent of the pointer type carries the pointer fields.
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

function setup(options: ConstructorParameters<typeof Doodl>[1] = {}): {
  doodl: Doodl;
  canvas: HTMLCanvasElement;
} {
  const canvas = createCanvas();
  const doodl = new Doodl(canvas, options);
  instances.push(doodl);
  return { doodl, canvas };
}

function pointer(
  type: string,
  x: number,
  y: number,
  p: { id?: number; kind?: "touch" | "pen"; primary?: boolean } = {}
): MouseEvent {
  const e = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true });
  Object.defineProperties(e, {
    pointerId: { value: p.id ?? 1 },
    pointerType: { value: p.kind ?? "touch" },
    isPrimary: { value: p.primary ?? true },
  });
  return e;
}

type Kind = "touch" | "pen";

/** Finger (or pen) down at a, two moves towards b, up at b */
function drag(
  canvas: HTMLCanvasElement,
  a: [number, number],
  b: [number, number],
  kind: Kind = "touch"
): void {
  const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  canvas.dispatchEvent(pointer("pointerdown", a[0], a[1], { kind }));
  window.dispatchEvent(pointer("pointermove", mid[0], mid[1], { kind }));
  window.dispatchEvent(pointer("pointermove", b[0], b[1], { kind }));
  window.dispatchEvent(pointer("pointerup", b[0], b[1], { kind }));
}

const tap = (canvas: HTMLCanvasElement, x: number, y: number): void => {
  canvas.dispatchEvent(pointer("pointerdown", x, y));
  window.dispatchEvent(pointer("pointerup", x, y));
};

describe("a finger or a pen draws like the mouse", () => {
  for (const kind of ["touch", "pen"] as const) {
    for (const tool of ["rect", "ellipse", "freehand"] as const) {
      test(`${kind} drag with ${tool} makes one shape and one undo step`, () => {
        const { doodl, canvas } = setup({ initialTool: tool });
        drag(canvas, [50, 50], [150, 120], kind);
        expect(doodl.getShapes()).toHaveLength(1);
        expect(doodl.getShapes()[0]!.type).toBe(tool);
        expect(doodl.canUndo()).toBe(true);
        doodl.undo();
        expect(doodl.getShapes()).toHaveLength(0);
      });
    }
  }

  test("the browser's mouse events after the touch add nothing", () => {
    const { doodl, canvas } = setup({ initialTool: "rect" });
    drag(canvas, [50, 50], [150, 120]);
    canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 150, clientY: 120, bubbles: true }));
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: 150, clientY: 120 }));
    expect(doodl.getShapes()).toHaveLength(1);
  });

  test("a second finger makes no shape", () => {
    const { doodl, canvas } = setup({ initialTool: "rect" });
    canvas.dispatchEvent(pointer("pointerdown", 50, 50, { id: 1 }));
    canvas.dispatchEvent(pointer("pointerdown", 300, 200, { id: 2, primary: false }));
    window.dispatchEvent(pointer("pointermove", 320, 220, { id: 2, primary: false }));
    window.dispatchEvent(pointer("pointerup", 320, 220, { id: 2, primary: false }));
    expect(doodl.getShapes()).toHaveLength(0);
    // the first finger still draws its own rectangle
    window.dispatchEvent(pointer("pointermove", 150, 120, { id: 1 }));
    window.dispatchEvent(pointer("pointerup", 150, 120, { id: 1 }));
    expect(doodl.getShapes()).toHaveLength(1);
    expect(doodl.getShapes()[0]).toMatchObject({ x: 50, y: 50, width: 100, height: 70 });
  });
});

describe("pointercancel (the browser took the touch)", () => {
  test("mid-draw leaves no shape, no preview and no undo step", () => {
    const { doodl, canvas } = setup({ initialTool: "rect" });
    canvas.dispatchEvent(pointer("pointerdown", 50, 50));
    window.dispatchEvent(pointer("pointermove", 150, 120));
    window.dispatchEvent(pointer("pointercancel", 150, 120));
    window.dispatchEvent(pointer("pointerup", 150, 120)); // late: nobody listens
    expect(doodl.getShapes()).toHaveLength(0);
    expect(doodl.canUndo()).toBe(false);
    // the next drag is a fresh one
    drag(canvas, [10, 10], [60, 60]);
    expect(doodl.getShapes()).toHaveLength(1);
  });

  test("mid-drag of a selected shape puts it back, keeps the selection, adds no step", () => {
    const { doodl, canvas } = setup({ initialTool: "select" });
    doodl.addShape({
      id: "a", type: "rect", x: 50, y: 50, width: 100, height: 80, style: doodl.getStyle(),
    } as never);
    doodl.clearHistory();
    doodl.select(["a"]);

    canvas.dispatchEvent(pointer("pointerdown", 100, 90));
    window.dispatchEvent(pointer("pointermove", 160, 140));
    expect(doodl.getShapes()[0]).toMatchObject({ x: 110, y: 100 });
    window.dispatchEvent(pointer("pointercancel", 160, 140));

    expect(doodl.getShapes()[0]).toMatchObject({ x: 50, y: 50 });
    expect(doodl.getSelectedIds()).toEqual(["a"]);
    expect(doodl.canUndo()).toBe(false);
  });
});

describe("Select with a finger", () => {
  function withRect(): { doodl: Doodl; canvas: HTMLCanvasElement } {
    const s = setup({ initialTool: "select" });
    s.doodl.addShape({
      id: "a", type: "rect", x: 50, y: 50, width: 100, height: 80, style: s.doodl.getStyle(),
    } as never);
    s.doodl.clearHistory();
    return s;
  }

  test("a drag on empty space does nothing (the page scrolls), and keeps the selection", () => {
    const { doodl, canvas } = withRect();
    doodl.select(["a"]);
    drag(canvas, [300, 250], [300, 100]);
    expect(doodl.getShapes()).toHaveLength(1);
    expect(doodl.getShapes()[0]).toMatchObject({ x: 50, y: 50 });
    expect(doodl.getSelectedIds()).toEqual(["a"]);
    expect(doodl.canUndo()).toBe(false);
  });

  test("a drag that starts on an unselected shape does not select it (a scroll over it)", () => {
    const { doodl, canvas } = withRect();
    drag(canvas, [100, 90], [100, 20]);
    expect(doodl.getSelectedIds()).toEqual([]);
    expect(doodl.getShapes()[0]).toMatchObject({ x: 50, y: 50 });
  });

  test("a tap on a shape selects it; a tap on empty space clears", () => {
    const { doodl, canvas } = withRect();
    tap(canvas, 100, 90);
    expect(doodl.getSelectedIds()).toEqual(["a"]);
    tap(canvas, 300, 250);
    expect(doodl.getSelectedIds()).toEqual([]);
  });

  test("a drag on the selected shape moves it, as one undo step", () => {
    const { doodl, canvas } = withRect();
    doodl.select(["a"]);
    drag(canvas, [100, 90], [130, 120]);
    expect(doodl.getShapes()[0]).toMatchObject({ x: 80, y: 80 });
    expect(doodl.getSelectedIds()).toEqual(["a"]);
    doodl.undo();
    expect(doodl.getShapes()[0]).toMatchObject({ x: 50, y: 50 });
    expect(doodl.canUndo()).toBe(false);
  });

  test("a drag on a resize handle of the selection resizes it", () => {
    const { doodl, canvas } = withRect();
    doodl.select(["a"]);
    // bottom-right corner handle
    drag(canvas, [150, 130], [190, 150]);
    expect(doodl.getShapes()[0]).toMatchObject({ x: 50, y: 50, width: 140, height: 100 });
  });

  test("an owned touch stops the scroll, an empty-space touch does not", () => {
    const { doodl, canvas } = withRect();
    const touchMove = () => new Event("touchmove", { bubbles: true, cancelable: true });

    doodl.select(["a"]);
    canvas.dispatchEvent(pointer("pointerdown", 100, 90));
    const grabbed = touchMove();
    canvas.dispatchEvent(grabbed);
    expect(grabbed.defaultPrevented).toBe(true);
    window.dispatchEvent(pointer("pointerup", 100, 90));

    canvas.dispatchEvent(pointer("pointerdown", 300, 250));
    const free = touchMove();
    canvas.dispatchEvent(free);
    expect(free.defaultPrevented).toBe(false);
  });
});

describe("readOnly with a finger", () => {
  test("a tap still selects; a drag moves nothing and the page may scroll", () => {
    const { doodl, canvas } = setup({ readOnly: true });
    doodl.addShape({
      id: "a", type: "rect", x: 50, y: 50, width: 100, height: 80, style: doodl.getStyle(),
    } as never);
    tap(canvas, 100, 90);
    expect(doodl.getSelectedIds()).toEqual(["a"]);
    drag(canvas, [100, 90], [200, 200]);
    expect(doodl.getShapes()[0]).toMatchObject({ x: 50, y: 50 });

    const move = new Event("touchmove", { bubbles: true, cancelable: true });
    canvas.dispatchEvent(pointer("pointerdown", 100, 90));
    canvas.dispatchEvent(move);
    expect(move.defaultPrevented).toBe(false);
  });
});

describe("touch-action", () => {
  const SCROLLS = "pan-x pan-y pinch-zoom";

  test("Select lets the page scroll and zoom", () => {
    const { canvas } = setup({ initialTool: "select" });
    expect(canvas.style.touchAction).toBe(SCROLLS);
  });

  test("every other tool takes the touch", () => {
    const { doodl, canvas } = setup();
    for (const tool of [
      "rect", "ellipse", "polygon", "freehand", "highlight", "text",
      "text-highlight", "text-unhighlight",
    ] as const) {
      doodl.setTool(tool);
      expect(canvas.style.touchAction, tool).toBe("none");
    }
    doodl.setTool("select");
    expect(canvas.style.touchAction).toBe(SCROLLS);
  });

  test("an instance made with a drawing tool starts with none", () => {
    const { canvas } = setup({ initialTool: "freehand" });
    expect(canvas.style.touchAction).toBe("none");
  });

  test("readOnly never blocks scrolling, and gives it back on the way out", () => {
    const { doodl, canvas } = setup({ initialTool: "rect" });
    expect(canvas.style.touchAction).toBe("none");
    doodl.setReadOnly(true);
    expect(canvas.style.touchAction).toBe(SCROLLS);
    doodl.setReadOnly(false);
    // back on Select (readOnly locked the tool to it)
    expect(doodl.getTool()).toBe("select");
    expect(canvas.style.touchAction).toBe(SCROLLS);
    doodl.setTool("rect");
    expect(canvas.style.touchAction).toBe("none");
  });

  test("a readOnly instance made so scrolls", () => {
    const { canvas } = setup({ readOnly: true, initialTool: "rect" });
    expect(canvas.style.touchAction).toBe(SCROLLS);
  });

  test("destroy() leaves the canvas as it found it (a pooled canvas is reused)", () => {
    const { doodl, canvas } = setup({ initialTool: "rect" });
    doodl.destroy();
    expect(canvas.style.touchAction).toBe("");
  });
});

describe("touch: false (a host with its own touch handling)", () => {
  test("the canvas's touch-action is never set, nor cleared on destroy", () => {
    const canvas = createCanvas();
    canvas.style.touchAction = "pan-y";
    const doodl = new Doodl(canvas, { initialTool: "rect", touch: false });
    expect(canvas.style.touchAction).toBe("pan-y");
    doodl.setTool("select");
    doodl.setReadOnly(true);
    expect(canvas.style.touchAction).toBe("pan-y");
    doodl.destroy();
    expect(canvas.style.touchAction).toBe("pan-y");
  });

  test("a finger's pointer events draw nothing, and its touch moves still scroll", () => {
    const { doodl, canvas } = setup({ initialTool: "rect", touch: false });
    drag(canvas, [50, 50], [150, 120]);
    expect(doodl.getShapes()).toHaveLength(0);
    canvas.dispatchEvent(pointer("pointerdown", 50, 50));
    const move = new Event("touchmove", { bubbles: true, cancelable: true });
    canvas.dispatchEvent(move);
    expect(move.defaultPrevented).toBe(false);
  });

  test("the mouse events a tap leaves behind work as they always did", () => {
    const { doodl, canvas } = setup({ initialTool: "rect", touch: false });
    canvas.dispatchEvent(pointer("pointerdown", 50, 50));
    canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 50, clientY: 50, bubbles: true }));
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 150, clientY: 120 }));
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: 150, clientY: 120 }));
    expect(doodl.getShapes()).toHaveLength(1);
  });

  test("the mouse draws as before", () => {
    const { doodl, canvas } = setup({ initialTool: "rect", touch: false });
    canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 10, clientY: 10, bubbles: true }));
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 90, clientY: 60 }));
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: 90, clientY: 60 }));
    expect(doodl.getShapes()).toHaveLength(1);
  });
});
