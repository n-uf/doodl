// @vitest-environment jsdom
/**
 * The bounds policy measures the canvas in logical (CSS) pixels: the size the
 * render driver recorded, divided by scale. canvas.width is the physical
 * buffer (logical * dpr), so using it made the limit DPR times too large.
 * Loading (importJSON, setState, initialState) never applies the policy.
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

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext = (() => fakeContext()) as unknown as typeof canvas.getContext;
  canvas.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: width, bottom: height, width, height, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  document.body.appendChild(canvas);
  return canvas;
}

function setDpr(value: number): void {
  Object.defineProperty(window, "devicePixelRatio", { value, configurable: true });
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
  vi.restoreAllMocks();
  setDpr(1);
});

function create(
  options: ConstructorParameters<typeof Doodl>[1] = {},
  size: { width: number; height: number } = { width: W, height: H }
): { doodl: Doodl; canvas: HTMLCanvasElement } {
  const canvas = createCanvas(size.width, size.height);
  const doodl = new Doodl(canvas, options);
  instances.push(doodl);
  return { doodl, canvas };
}

function rect(doodl: Doodl, id: string, x: number, y: number, width = 50, height = 50) {
  return { id, type: "rect", x, y, width, height, style: doodl.getStyle() } as never;
}

type Rect = { id: string; x: number; y: number; width: number; height: number };
const rects = (doodl: Doodl) => doodl.getShapes() as unknown as Rect[];
function only(doodl: Doodl): Rect {
  const all = rects(doodl);
  expect(all).toHaveLength(1);
  return all[0] as Rect;
}

describe("bounds policy at DPR 1, 2 and 3", () => {
  for (const dpr of [1, 2, 3]) {
    describe(`DPR ${dpr}`, () => {
      beforeEach(() => setDpr(dpr));

      test("the buffer is physical, the limit is the logical size", () => {
        const { doodl, canvas } = create();
        expect(canvas.width).toBe(W * dpr);
        expect(doodl.getDimensions()).toEqual({ width: W, height: H });

        // a shape just inside the logical edge is kept, one just past it is not
        doodl.setBoundsPolicy("reject");
        vi.spyOn(console, "warn").mockImplementation(() => undefined);
        doodl.addShape(rect(doodl, "in", W - 50, H - 50));
        doodl.addShape(rect(doodl, "out", W - 49, H - 50));
        expect(doodl.getShapes().map((s) => s.id)).toEqual(["in"]);
      });

      test('setShapes with "constrain" pulls a shape past the edge back to the logical edge', () => {
        const { doodl } = create({ boundsPolicy: "constrain" });
        doodl.setShapes([rect(doodl, "a", W + 100, H + 100)]);
        const a = only(doodl);
        expect(a.x + a.width).toBe(W);
        expect(a.y + a.height).toBe(H);
      });

      test('setShapes with "reject" drops a shape past the logical edge and keeps one inside', () => {
        const { doodl } = create({ boundsPolicy: "reject" });
        vi.spyOn(console, "warn").mockImplementation(() => undefined);
        doodl.setShapes([rect(doodl, "out", W + 10, 10), rect(doodl, "in", W - 60, 10)]);
        expect(doodl.getShapes().map((s) => s.id)).toEqual(["in"]);
      });

      test('addShape with "constrain" ends at the logical edge', () => {
        const { doodl } = create({ boundsPolicy: "constrain" });
        doodl.addShape(rect(doodl, "a", W + 100, 10));
        const a = only(doodl);
        expect(a.x + a.width).toBe(W);
      });
    });
  }
});

describe("a move or resize past the edge stops at the logical edge", () => {
  function drag(canvas: HTMLCanvasElement, from: [number, number], to: [number, number]): void {
    canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: from[0], clientY: from[1], bubbles: true }));
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: to[0], clientY: to[1] }));
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: to[0], clientY: to[1] }));
  }

  for (const dpr of [1, 2]) {
    test(`moving a rect far right and down at DPR ${dpr}`, () => {
      setDpr(dpr);
      const { doodl, canvas } = create();
      doodl.addShape(rect(doodl, "a", 100, 100));
      doodl.select(["a"]);

      // grab its middle and drag well past the canvas
      drag(canvas, [125, 125], [5000, 4000]);

      const a = only(doodl);
      expect(a.x + a.width).toBe(W);
      expect(a.y + a.height).toBe(H);
    });
  }

  test("moving a rect left and up at DPR 2 stops at 0", () => {
    setDpr(2);
    const { doodl, canvas } = create();
    doodl.addShape(rect(doodl, "a", 100, 100));
    doodl.select(["a"]);
    drag(canvas, [125, 125], [-5000, -4000]);
    const a = only(doodl);
    expect([a.x, a.y]).toEqual([0, 0]);
  });

  test("resizing a rect from its corner past the edge at DPR 2 stops at the logical edge", () => {
    setDpr(2);
    // Without the pointer clamp the policy alone must stop the corner: (450, 350)
    // is outside the 400x300 canvas but inside its 800x600 buffer.
    const { doodl, canvas } = create({ clampInput: false });
    doodl.addShape(rect(doodl, "a", 100, 100));
    doodl.select(["a"]);
    // bottom-right corner handle
    drag(canvas, [150, 150], [450, 350]);
    const a = only(doodl);
    expect(a.x + a.width).toBe(W);
    expect(a.y + a.height).toBe(H);
  });
});

describe("a scale other than 1", () => {
  // Shape coordinates are canvas units / scale: a 400x300 canvas at scale 2 holds 200x150.
  for (const dpr of [1, 2]) {
    test(`at DPR ${dpr} and scale 2, "constrain" ends at 200x150`, () => {
      setDpr(dpr);
      const { doodl } = create({ boundsPolicy: "constrain", scale: 2 });
      doodl.setShapes([rect(doodl, "b", 400, 400)]);
      const b = only(doodl);
      expect(b.x + b.width).toBe(W / 2);
      expect(b.y + b.height).toBe(H / 2);

      doodl.setShapes([]);
      doodl.addShape(rect(doodl, "a", 400, 400));
      const a = only(doodl);
      expect(a.x + a.width).toBe(W / 2);
      expect(a.y + a.height).toBe(H / 2);
    });

    test(`at DPR ${dpr}, setScale(2) after creation moves the limit to 200x150`, () => {
      setDpr(dpr);
      const { doodl } = create({ boundsPolicy: "reject" });
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      doodl.setScale(2);
      doodl.setShapes([rect(doodl, "in", 150, 100), rect(doodl, "out", 160, 100)]);
      expect(doodl.getShapes().map((s) => s.id)).toEqual(["in"]);
    });
  }
});

describe("fractional DPR", () => {
  test("DPR 1.25 with a 401x301 canvas uses 401x301, not the rounded buffer's 400.8", () => {
    setDpr(1.25);
    const { doodl, canvas } = create({ boundsPolicy: "reject" }, { width: 401, height: 301 });
    // Math.round(401 * 1.25) = 501, and 501 / 1.25 = 400.8
    expect(canvas.width).toBe(501);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    // flush with the 401 edge: kept; a 400.8 limit would refuse it
    doodl.addShape(rect(doodl, "flush", 351, 251));
    doodl.setShapes([rect(doodl, "flush", 351, 251), rect(doodl, "past", 352, 10)]);
    expect(doodl.getShapes().map((s) => s.id)).toEqual(["flush"]);
  });

  test("setDimensions moves the limit with it", () => {
    setDpr(2);
    const { doodl } = create({ boundsPolicy: "reject" });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    doodl.setDimensions(200, 100);
    doodl.setShapes([rect(doodl, "in", 150, 50), rect(doodl, "out", 160, 50)]);
    expect(doodl.getShapes().map((s) => s.id)).toEqual(["in"]);
  });
});

describe("loading never applies the bounds policy", () => {
  const saved = JSON.stringify({
    shapes: [{ id: "far", type: "rect", x: 900, y: 700, width: 50, height: 50, style: {} }],
  });

  for (const policy of ["constrain", "reject"] as const) {
    test(`importJSON, setState and initialState keep a shape past the edge under "${policy}" at DPR 2`, () => {
      setDpr(2);
      const kept = [{ id: "far", x: 900, y: 700 }];

      const { doodl } = create({ boundsPolicy: policy });
      doodl.importJSON(saved);
      expect(rects(doodl)).toMatchObject(kept);

      const { doodl: second } = create({ boundsPolicy: policy });
      second.setState(JSON.parse(saved));
      expect(rects(second)).toMatchObject(kept);

      const { doodl: third } = create({ boundsPolicy: policy, initialState: JSON.parse(saved) });
      expect(rects(third)).toMatchObject(kept);
    });
  }
});
