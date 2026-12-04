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

function create(options: ConstructorParameters<typeof Doodl>[1] = {}): {
  doodl: Doodl;
  canvas: HTMLCanvasElement;
} {
  const canvas = createCanvas();
  const doodl = new Doodl(canvas, options);
  instances.push(doodl);
  return { doodl, canvas };
}

describe("Doodl input clamp at high DPR", () => {
  for (const dpr of [2, 3]) {
    test(`a rect dragged past the edge ends at ${W}x${H} at DPR ${dpr}`, () => {
      setDpr(dpr);
      const { doodl, canvas } = create({ initialTool: "rect" });
      // RenderDriver sized the buffer physically
      expect(canvas.width).toBe(W * dpr);

      canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 100, clientY: 100, bubbles: true }));
      window.dispatchEvent(new MouseEvent("mousemove", { clientX: 5000, clientY: 4000 }));
      window.dispatchEvent(new MouseEvent("mouseup", { clientX: 5000, clientY: 4000 }));

      const [rect] = doodl.getShapes();
      expect(rect).toBeDefined();
      const r = rect as unknown as { x: number; y: number; width: number; height: number };
      expect(r.x + r.width).toBe(W);
      expect(r.y + r.height).toBe(H);
    });
  }
});

describe("Doodl bounds policy at high DPR", () => {
  test("a shape outside the logical canvas is rejected at DPR 2, one inside is kept", () => {
    setDpr(2);
    const { doodl } = create({ boundsPolicy: "reject" });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const rect = (id: string, x: number) =>
      ({ id, type: "rect", x, y: 10, width: 50, height: 50, style: doodl.getStyle() }) as never;

    // x 500..550 is inside the 800px buffer but outside the 400px canvas
    doodl.addShape(rect("out", 500));
    doodl.addShape(rect("in", 100));
    warn.mockRestore();

    expect(doodl.getShapes().map((s) => s.id)).toEqual(["in"]);
  });
});

describe("Doodl keyboard: preventDefault only when acted", () => {
  test("a readOnly instance leaves Backspace and Ctrl+Z to the page but handles Escape", () => {
    const { doodl } = create({ readOnly: true });
    const cancel = vi.spyOn(
      doodl as unknown as { _cancelCurrentOperation: () => void },
      "_cancelCurrentOperation"
    );

    expect(press(document.body, "Backspace")).toBe(false);
    expect(press(document.body, "Delete")).toBe(false);
    expect(press(document.body, "z", { ctrlKey: true })).toBe(false);
    expect(press(document.body, "y", { ctrlKey: true })).toBe(false);
    expect(cancel).not.toHaveBeenCalled();

    expect(press(document.body, "Escape")).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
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
