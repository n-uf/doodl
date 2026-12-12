// @vitest-environment jsdom
/**
 * Doodl instance wired to the real drivers: the DPR clamp and which keys
 * the instance cancels. jsdom has no canvas, so the 2D context is a no-op
 * proxy and the render loop is stubbed out.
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

function createCanvas(width = W, height = H): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext = (() => fakeContext()) as unknown as typeof canvas.getContext;
  // Pointer coordinates are relative to the canvas origin; its size does not matter here.
  canvas.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: width, bottom: height, width, height, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  document.body.appendChild(canvas);
  return canvas;
}

function setDpr(value: number): void {
  Object.defineProperty(window, "devicePixelRatio", { value, configurable: true });
}

function press(
  el: Element,
  key: string,
  init: KeyboardEventInit = {}
): boolean {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    composed: true,
    cancelable: true,
    ...init,
  });
  el.dispatchEvent(event);
  return event.defaultPrevented;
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
  setDpr(1);
});

function create(
  options: ConstructorParameters<typeof Doodl>[1] = {},
  size: { width: number; height: number } = { width: W, height: H }
): {
  doodl: Doodl;
  canvas: HTMLCanvasElement;
} {
  const canvas = createCanvas(size.width, size.height);
  const doodl = new Doodl(canvas, options);
  instances.push(doodl);
  return { doodl, canvas };
}

/** Draw a rect from (50,50) to far outside the canvas; returns its bottom-right corner. */
function dragRectOutside(doodl: Doodl, canvas: HTMLCanvasElement): { x: number; y: number } {
  const before = doodl.getShapes().length;
  // (a press on the selected rect, the one just drawn, would move it: `selectionAdjustingTools`)
  doodl.select([]);
  canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 50, clientY: 50, bubbles: true }));
  window.dispatchEvent(new MouseEvent("mousemove", { clientX: 5000, clientY: 4000 }));
  window.dispatchEvent(new MouseEvent("mouseup", { clientX: 5000, clientY: 4000 }));

  const shapes = doodl.getShapes();
  expect(shapes).toHaveLength(before + 1);
  const r = shapes[shapes.length - 1] as unknown as { x: number; y: number; width: number; height: number };
  return { x: r.x + r.width, y: r.y + r.height };
}

describe("Doodl input clamp at high DPR", () => {
  for (const dpr of [2, 3]) {
    test(`a rect dragged past the edge ends at ${W}x${H} at DPR ${dpr}`, () => {
      setDpr(dpr);
      const { doodl, canvas } = create({ initialTool: "rect" });
      // RenderDriver sized the buffer physically
      expect(canvas.width).toBe(W * dpr);

      expect(dragRectOutside(doodl, canvas)).toEqual({ x: W, y: H });
    });
  }

  test("a fractional DPR clamps to the recorded logical size (401x301 at 1.25)", () => {
    setDpr(1.25);
    const { doodl, canvas } = create({ initialTool: "rect" }, { width: 401, height: 301 });
    // Math.round(401 * 1.25) = 501, and 501 / 1.25 = 400.8
    expect(canvas.width).toBe(501);

    expect(dragRectOutside(doodl, canvas)).toEqual({ x: 401, y: 301 });
  });

  test("setDimensions(200, 100) at DPR 2 clamps to 200x100, and a later DPR change does not move it", () => {
    setDpr(2);
    const { doodl, canvas } = create({ initialTool: "rect" });

    doodl.setDimensions(200, 100);
    expect(canvas.width).toBe(400);
    expect(dragRectOutside(doodl, canvas)).toEqual({ x: 200, y: 100 });

    // The window's ratio changes (zoom, another monitor) but the canvas was not
    // resized: the recorded logical size still rules.
    setDpr(1);
    expect(dragRectOutside(doodl, canvas)).toEqual({ x: 200, y: 100 });
  });
});

describe("Doodl keyboard: preventDefault only when acted", () => {
  test("a readOnly instance leaves Backspace, Ctrl+Z and Escape to the page, and keeps its selection", () => {
    const { doodl } = create({ readOnly: true });
    doodl.setShapes([
      { id: "a", type: "rect", x: 10, y: 10, width: 50, height: 50, style: doodl.getStyle() } as never,
    ]);
    doodl.select(["a"]);
    const shapes = JSON.stringify(doodl.getAllShapes());
    const fired: string[] = [];
    for (const event of ["shapesChange", "stateChange", "selectionChange", "historyChange", "toolChange"] as const) {
      doodl.on(event, () => fired.push(event));
    }

    expect(press(document.body, "Backspace")).toBe(false);
    expect(press(document.body, "Delete")).toBe(false);
    expect(press(document.body, "z", { ctrlKey: true })).toBe(false);
    expect(press(document.body, "y", { ctrlKey: true })).toBe(false);
    // Escape, with no gesture to cancel, is left to the page too and does not
    // touch the selection
    expect(press(document.body, "Escape")).toBe(false);

    expect(fired).toEqual([]);
    expect(JSON.stringify(doodl.getAllShapes())).toBe(shapes);
    expect(doodl.getSelectedIds()).toEqual(["a"]);
  });

  test("a writable instance cancels Backspace and Ctrl+Z only when they act", () => {
    const { doodl } = create();
    doodl.addShape({
      id: "a",
      type: "rect",
      x: 10,
      y: 10,
      width: 50,
      height: 50,
      style: doodl.getStyle(),
    } as never);

    // nothing selected, nothing to undo yet: the page keeps its keys
    expect(press(document.body, "Backspace")).toBe(false);

    doodl.select(["a"]);
    expect(doodl.getSelectedIds()).toEqual(["a"]);
    expect(press(document.body, "Backspace")).toBe(true);
    expect(doodl.getShapes()).toHaveLength(0);

    // the delete is in history now
    expect(press(document.body, "z", { ctrlKey: true })).toBe(true);
    expect(doodl.getShapes()).toHaveLength(1);
  });
});
