// @vitest-environment jsdom
/**
 * `performanceConfig.rendering.maxDevicePixelRatio` caps the ratio the canvas is
 * sized and scaled by; without it the display's ratio is used as before.
 */

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Doodl } from "../doodl";
import { registerBuiltinShapes } from "../shapes/register-builtins";

const W = 600;
const H = 400;

function setDpr(value: number): void {
  Object.defineProperty(window, "devicePixelRatio", { value, configurable: true });
}

function createCanvas(transforms: number[]): HTMLCanvasElement {
  const fns = new Map<string, unknown>();
  const ctx = new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === "getTransform") return () => ({ a: 1, d: 1 });
        if (prop === "measureText") return () => ({ width: 0 });
        if (prop === "setTransform") return (a: number) => void transforms.push(a);
        if (!fns.has(prop)) fns.set(prop, () => undefined);
        return fns.get(prop);
      },
      set: () => true,
    }
  ) as unknown as CanvasRenderingContext2D;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  canvas.getContext = (() => ctx) as unknown as typeof canvas.getContext;
  canvas.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: W, bottom: H, width: W, height: H, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  document.body.appendChild(canvas);
  return canvas;
}

const instances: Doodl[] = [];

function make(
  max: number | undefined,
  scale = 1
): { doodl: Doodl; canvas: HTMLCanvasElement; transforms: number[] } {
  const transforms: number[] = [];
  const canvas = createCanvas(transforms);
  const doodl = new Doodl(canvas, {
    scale,
    performanceConfig: max === undefined ? undefined : { rendering: { maxDevicePixelRatio: max } },
  });
  instances.push(doodl);
  // `render()` asks for a frame and paints it at once
  const render = doodl.render.bind(doodl);
  doodl.render = () => {
    render();
    for (const frame of frames.splice(0)) frame(0);
  };
  return { doodl, canvas, transforms };
}

/** The animation frames asked for, run by hand */
let frames: FrameRequestCallback[] = [];

beforeEach(() => {
  registerBuiltinShapes();
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
});

afterEach(() => {
  for (const d of instances.splice(0)) d.destroy();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  setDpr(1);
});

describe("maxDevicePixelRatio", () => {
  test("by default the display's ratio is used", () => {
    setDpr(3);
    const { canvas, transforms, doodl } = make(undefined, 2);
    expect(canvas.width).toBe(W * 3);
    expect(canvas.height).toBe(H * 3);
    transforms.length = 0;
    doodl.render();
    expect(transforms[0]).toBe(6);
  });

  test("a cap below the display's ratio sizes the buffer and scales the context by the cap", () => {
    setDpr(3);
    const { canvas, transforms, doodl } = make(1.5, 2);
    expect(canvas.width).toBe(W * 1.5);
    expect(canvas.height).toBe(H * 1.5);
    // CSS size is unchanged
    expect(canvas.style.width).toBe(`${W}px`);
    expect(canvas.style.height).toBe(`${H}px`);
    transforms.length = 0;
    doodl.render();
    expect(transforms[0]).toBe(3); // 1.5 * scale 2
  });

  test("a cap above the display's ratio changes nothing", () => {
    setDpr(2);
    const { canvas } = make(4);
    expect(canvas.width).toBe(W * 2);
  });

  test("setDimensions keeps the cap", () => {
    setDpr(3);
    const { canvas, doodl } = make(1);
    doodl.setDimensions(800, 500);
    expect(canvas.width).toBe(800);
    expect(canvas.height).toBe(500);
    expect(canvas.style.width).toBe("800px");
  });

  test("setMaxDevicePixelRatio resizes the buffer of a live instance and keeps shapes, selection and history", () => {
    setDpr(3);
    const { canvas, transforms, doodl } = make(undefined, 2);
    expect(canvas.width).toBe(W * 3);
    const rect = (id: string, x: number) =>
      ({
        id,
        type: "rect",
        x,
        y: 10,
        width: 20,
        height: 20,
        style: { stroke: "#000", strokeWidth: 2, fill: "#f00" },
      }) as never;
    doodl.setShapes([rect("r", 100)]);
    doodl.addShape(rect("s", 10));
    doodl.select(["s"]);

    doodl.setMaxDevicePixelRatio(1.5);
    expect(canvas.width).toBe(W * 1.5);
    expect(canvas.height).toBe(H * 1.5);
    // CSS size is unchanged
    expect(canvas.style.width).toBe(`${W}px`);
    expect(canvas.style.height).toBe(`${H}px`);
    transforms.length = 0;
    doodl.render();
    expect(transforms[0]).toBe(3); // 1.5 * scale 2
    expect(doodl.getSelectedIds()).toEqual(["s"]);
    expect(doodl.canUndo()).toBe(true);
    expect(doodl.getShapes()).toHaveLength(2);

    // raised above the display's ratio, lowered, removed: the buffer follows
    doodl.setMaxDevicePixelRatio(4);
    expect(canvas.width).toBe(W * 3);
    doodl.setMaxDevicePixelRatio(1);
    expect(canvas.width).toBe(W);
    doodl.setMaxDevicePixelRatio(undefined);
    expect(canvas.width).toBe(W * 3);
    // a value that is not a positive finite number means no cap
    doodl.setMaxDevicePixelRatio(1);
    doodl.setMaxDevicePixelRatio(Number.NaN);
    expect(canvas.width).toBe(W * 3);
    expect(doodl.canUndo()).toBe(true);
  });

  test("a cap set later is kept by setDimensions", () => {
    setDpr(3);
    const { canvas, doodl } = make(undefined);
    doodl.setMaxDevicePixelRatio(1);
    doodl.setDimensions(800, 500);
    expect(canvas.width).toBe(800);
    expect(canvas.height).toBe(500);
  });

  test("pointer input and hit tests stay in CSS pixels", () => {
    setDpr(3);
    const { canvas, doodl } = make(1);
    doodl.setShapes([
      {
        id: "r",
        type: "rect",
        x: 100,
        y: 100,
        width: 200,
        height: 100,
        style: { stroke: "#000", strokeWidth: 2, fill: "#f00" },
      } as never,
    ]);
    canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 150, clientY: 150, bubbles: true }));
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: 150, clientY: 150 }));
    expect(doodl.getSelectedIds()).toEqual(["r"]);
  });

  test("a value that is not a positive finite number is ignored", () => {
    setDpr(2);
    for (const bad of [0, -1, Number.NaN]) {
      const { canvas } = make(bad);
      expect(canvas.width).toBe(W * 2);
    }
  });
});
