// @vitest-environment jsdom
/**
 * A click on a selected shape that sits past the canvas edge (a stored shape:
 * loading never applies the bounds policy) moves nothing: the select tool does
 * not re-apply the policy on a click that did not move. It used to move the
 * shape by its overflow.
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

const click = (canvas: HTMLCanvasElement, x: number, y: number): void => {
  canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: x, clientY: y, bubbles: true }));
  window.dispatchEvent(new MouseEvent("mouseup", { clientX: x, clientY: y }));
};

describe("a click on a shape past the canvas edge", () => {
  test("the first click selects it and the second leaves it exactly where it is", () => {
    const canvas = createCanvas();
    const doodl = new Doodl(canvas, { initialTool: "select" });
    instances.push(doodl);
    // 100 wide from x = 350 on a 400 canvas: it runs 50 past the edge
    const style = doodl.getStyle();
    doodl.setShapes([{ id: "edge", type: "rect", x: 350, y: 50, width: 100, height: 80, style } as never]);
    const before = doodl.getAllShapes()[0];
    const onChange = vi.fn();
    doodl.on("shapesChange", onChange);

    click(canvas, 370, 90); // selects
    expect(doodl.getSelectedIds()).toEqual(["edge"]);
    click(canvas, 370, 90); // a click on the selected shape
    click(canvas, 370, 90); // and another

    expect(doodl.getAllShapes()[0]).toStrictEqual(before);
    expect(doodl.canUndo()).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
  });

  test("a real drag still holds it to the canvas", () => {
    const canvas = createCanvas();
    const doodl = new Doodl(canvas, { initialTool: "select" });
    instances.push(doodl);
    const style = doodl.getStyle();
    doodl.setShapes([{ id: "edge", type: "rect", x: 300, y: 50, width: 80, height: 80, style } as never]);
    doodl.select(["edge"]);

    canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 340, clientY: 90, bubbles: true }));
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 380, clientY: 90 }));
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 395, clientY: 90 }));
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: 395, clientY: 90 }));

    const moved = doodl.getAllShapes()[0] as unknown as { x: number; width: number };
    expect(moved.x).toBeGreaterThan(300);
    expect(moved.x + moved.width).toBeLessThanOrEqual(W);
  });
});
