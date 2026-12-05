// @vitest-environment jsdom
/**
 * `updateShapes`: several shapes change as ONE undo step, the selection stays,
 * `shapesChange` fires once, and a call that changes nothing is no step.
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

type Rect = { x: number; y: number; width: number; height: number; style: { fill: string } };

/** `DrawShape` has no geometry fields, so a patch of `x` needs this wider overload */
type LooseDoodl = Doodl & {
  updateShapes(patches: { id: string; patch: Record<string, unknown> }[]): void;
};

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

/** Select tool, rects "a", "b", "c", nothing in history, "a" and "b" selected. */
function setup(): { doodl: LooseDoodl; canvas: HTMLCanvasElement } {
  const canvas = createCanvas();
  const doodl = new Doodl(canvas, { initialTool: "select" }) as LooseDoodl;
  instances.push(doodl);
  const style = doodl.getStyle();
  doodl.addShape({ id: "a", type: "rect", x: 50, y: 50, width: 100, height: 80, style } as never);
  doodl.addShape({ id: "b", type: "rect", x: 200, y: 50, width: 60, height: 60, style } as never);
  doodl.addShape({ id: "c", type: "rect", x: 200, y: 150, width: 60, height: 60, style } as never);
  doodl.clearHistory();
  doodl.select(["a", "b"]);
  return { doodl, canvas };
}

const rect = (doodl: Doodl, id: string): Rect =>
  doodl.getAllShapes().find((s) => s.id === id) as unknown as Rect;

describe("updateShapes", () => {
  test("several shapes change as one undo step; one undo and one redo cover them all", () => {
    const { doodl } = setup();
    doodl.updateShapes([
      { id: "a", patch: { x: 10 } },
      { id: "b", patch: { x: 20, y: 30 } },
      { id: "c", patch: { y: 160 } },
    ]);
    expect(rect(doodl, "a").x).toBe(10);
    expect(rect(doodl, "b")).toMatchObject({ x: 20, y: 30 });
    expect(rect(doodl, "c").y).toBe(160);

    expect(doodl.undo()).toBe(true);
    expect(rect(doodl, "a").x).toBe(50);
    expect(rect(doodl, "b")).toMatchObject({ x: 200, y: 50 });
    expect(rect(doodl, "c").y).toBe(150);
    expect(doodl.canUndo()).toBe(false); // exactly one step

    expect(doodl.redo()).toBe(true);
    expect(rect(doodl, "a").x).toBe(10);
    expect(rect(doodl, "c").y).toBe(160);
    expect(doodl.canRedo()).toBe(false);
  });

  test("two patches of one shape both apply, in order", () => {
    const { doodl } = setup();
    doodl.updateShapes([
      { id: "a", patch: { x: 11 } },
      { id: "a", patch: { y: 22 } },
    ]);
    expect(rect(doodl, "a")).toMatchObject({ x: 11, y: 22 });
    doodl.undo();
    expect(rect(doodl, "a")).toMatchObject({ x: 50, y: 50 });
    expect(doodl.canUndo()).toBe(false);
  });

  test("the selection stays, and no selectionChange fires", () => {
    const { doodl } = setup();
    const onSelection = vi.fn();
    doodl.on("selectionChange", onSelection);
    doodl.updateShapes([
      { id: "a", patch: { x: 10 } },
      { id: "c", patch: { x: 10 } },
    ]);
    expect(doodl.getSelectedIds().sort()).toEqual(["a", "b"]);
    expect(onSelection).not.toHaveBeenCalled();
  });

  test("shapesChange fires once for the whole call", () => {
    const { doodl } = setup();
    const onChange = vi.fn();
    doodl.on("shapesChange", onChange);
    doodl.updateShapes([
      { id: "a", patch: { x: 10 } },
      { id: "b", patch: { x: 20 } },
      { id: "c", patch: { x: 30 } },
    ]);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  test("a call that changes nothing is no step and fires nothing", () => {
    const { doodl } = setup();
    const onChange = vi.fn();
    doodl.on("shapesChange", onChange);
    doodl.updateShapes([
      { id: "a", patch: { x: 50 } }, // the value it has
      { id: "nope", patch: { x: 1 } }, // unknown
    ]);
    doodl.updateShapes([]);
    expect(doodl.canUndo()).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
  });

  test("an unknown id is skipped; the rest still apply", () => {
    const { doodl } = setup();
    doodl.updateShapes([
      { id: "nope", patch: { x: 1 } },
      { id: "b", patch: { x: 25 } },
    ]);
    expect(rect(doodl, "b").x).toBe(25);
    expect(doodl.getAllShapes().map((s) => s.id)).toEqual(["a", "b", "c"]);
    doodl.undo();
    expect(doodl.canUndo()).toBe(false);
  });

  test("the shape's id cannot be changed by a patch", () => {
    const { doodl } = setup();
    doodl.updateShapes([{ id: "a", patch: { id: "z", x: 12 } }]);
    expect(doodl.getAllShapes().map((s) => s.id)).toEqual(["a", "b", "c"]);
    expect(rect(doodl, "a").x).toBe(12);
  });

  test("a style patch replaces the style object it names", () => {
    const { doodl } = setup();
    const style = rect(doodl, "a").style;
    doodl.updateShapes([
      { id: "a", patch: { style: { ...style, fill: "#ff0000" } } },
      { id: "b", patch: { style: { ...style, fill: "#00ff00" } } },
    ]);
    expect(rect(doodl, "a").style.fill).toBe("#ff0000");
    expect(rect(doodl, "b").style.fill).toBe("#00ff00");
    doodl.undo();
    expect(rect(doodl, "a").style.fill).toBe(style.fill);
    expect(rect(doodl, "b").style.fill).toBe(style.fill);
  });

  test("the bounds policy applies: constrain moves a shape back onto the canvas", () => {
    const { doodl } = setup();
    doodl.updateShapes([{ id: "a", patch: { x: 900 } }]); // 100 wide on a 400 canvas
    expect(rect(doodl, "a").x).toBe(W - 100);
  });

  test("the bounds policy applies: reject leaves a shape that would leave the canvas as it is", () => {
    const { doodl } = setup();
    doodl.setBoundsPolicy("reject");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    doodl.updateShapes([
      { id: "a", patch: { x: 900 } },
      { id: "b", patch: { x: 210 } },
    ]);
    warn.mockRestore();
    expect(rect(doodl, "a").x).toBe(50);
    expect(rect(doodl, "b").x).toBe(210);
    doodl.undo();
    expect(rect(doodl, "b").x).toBe(200);
    expect(doodl.canUndo()).toBe(false);
  });

  test("a shape that is not tracked changes without an undo step", () => {
    const { doodl } = setup();
    doodl.addShape({
      id: "t",
      type: "rect",
      x: 5,
      y: 5,
      width: 10,
      height: 10,
      style: doodl.getStyle(),
      behavior: "transient",
    } as never);
    doodl.clearHistory();
    doodl.updateShapes([{ id: "t", patch: { x: 40 } }]);
    expect(rect(doodl, "t").x).toBe(40);
    expect(doodl.canUndo()).toBe(false);
  });

  test("mid-drag: the drag so far settles as its own step first, so undo runs in order", () => {
    const { doodl, canvas } = setup();
    canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 100, clientY: 90, bubbles: true }));
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 130, clientY: 120 }));
    expect(rect(doodl, "a")).toMatchObject({ x: 80, y: 80 });

    doodl.updateShapes([{ id: "c", patch: { x: 300 } }]);

    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 140, clientY: 130 }));
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: 140, clientY: 130 }));
    expect(rect(doodl, "a")).toMatchObject({ x: 90, y: 90 });
    expect(rect(doodl, "c").x).toBe(300);

    // newest first: the rest of the drag, the update, the first part of the drag
    expect(doodl.undo()).toBe(true);
    expect(rect(doodl, "a")).toMatchObject({ x: 80, y: 80 });
    expect(rect(doodl, "c").x).toBe(300);
    expect(doodl.undo()).toBe(true);
    expect(rect(doodl, "a")).toMatchObject({ x: 80, y: 80 });
    expect(rect(doodl, "c").x).toBe(200);
    expect(doodl.undo()).toBe(true);
    expect(rect(doodl, "a")).toMatchObject({ x: 50, y: 50 });
    expect(doodl.canUndo()).toBe(false);
  });

  test("mid-drag, a call that changes nothing leaves the drag one step", () => {
    const { doodl, canvas } = setup();
    canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 100, clientY: 90, bubbles: true }));
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 130, clientY: 120 }));
    doodl.updateShapes([{ id: "c", patch: { x: 200 } }]);
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: 130, clientY: 120 }));
    doodl.undo();
    expect(rect(doodl, "a")).toMatchObject({ x: 50, y: 50 });
    expect(doodl.canUndo()).toBe(false);
  });
});
