// @vitest-environment jsdom
/**
 * The text style for new text, and the real text measurement behind the hit
 * area. jsdom has no canvas, so the 2D context is a stub whose `measureText`
 * reads the font the caller set and answers with a per-family glyph width
 * (the real metrics differ, the point is that they differ by family).
 */

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Doodl } from "../doodl";
import { findTopmostShapeAtPoint, getShapeBounds, hitTestShape } from "../shapes";
import { registerBuiltinShapes } from "../shapes/register-builtins";
import {
  DEFAULT_TEXT_STYLE,
  DEFAULT_TEXT_TOOL_STYLE,
  GENERIC_FONT_FAMILIES,
  type TextShape,
} from "../shapes/text";

const W = 400;
const H = 300;

/** Glyph width per em, by the family at the end of the font string */
const EM: Record<string, number> = {
  "sans-serif": 0.55,
  serif: 0.48,
  monospace: 0.6,
  cursive: 0.42,
};
let emOverride: Record<string, number> = {};
let measureCalls = 0;

function fakeContext(): CanvasRenderingContext2D {
  const state: Record<string, unknown> = { font: "10px sans-serif" };
  const fns = new Map<string, unknown>();
  return new Proxy(state, {
    get(t, prop: string) {
      if (prop === "getTransform") return () => ({ a: 1, d: 1 });
      if (prop === "measureText") {
        return (text: string) => {
          measureCalls++;
          const font = String(t.font);
          const size = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 10);
          const family = font.split("px ")[1] ?? "sans-serif";
          const em = emOverride[family] ?? EM[family] ?? 0.5;
          return { width: text.length * size * em };
        };
      }
      if (prop in t) return t[prop];
      if (!fns.has(prop)) fns.set(prop, () => undefined);
      return fns.get(prop);
    },
    set(t, prop: string, value) {
      t[prop] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

function createCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = fakeContext();
  canvas.getContext = (() => ctx) as unknown as typeof canvas.getContext;
  canvas.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: W, bottom: H, width: W, height: H, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  document.body.appendChild(canvas);
  return canvas;
}

const instances: Doodl[] = [];

beforeEach(() => {
  registerBuiltinShapes();
  emOverride = {};
  measureCalls = 0;
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
});

afterEach(() => {
  for (const d of instances.splice(0)) d.destroy();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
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

function click(canvas: HTMLCanvasElement, x: number, y: number): void {
  canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: x, clientY: y, bubbles: true }));
  window.dispatchEvent(new MouseEvent("mouseup", { clientX: x, clientY: y }));
}

/** Place text with the core's own text tool (the controller asks `prompt`) */
function placeText(
  doodl: Doodl,
  canvas: HTMLCanvasElement,
  text: string,
  at: [number, number] = [20, 20]
): TextShape {
  vi.stubGlobal("prompt", () => text);
  const tool = doodl.getTool?.();
  doodl.setTool("text");
  click(canvas, at[0], at[1]);
  doodl.setTool(tool ?? "select");
  const shapes = doodl.getShapes();
  return shapes[shapes.length - 1] as unknown as TextShape;
}

const textOf = (doodl: Doodl, id: string): TextShape =>
  doodl.getShapes().find((s) => s.id === id) as unknown as TextShape;

describe("text style for new text", () => {
  test("nothing set: the defaults, and text follows the drawing colour at full opacity", () => {
    const { doodl, canvas } = create();
    expect(doodl.getTextStyle()).toEqual(DEFAULT_TEXT_TOOL_STYLE);
    expect(DEFAULT_TEXT_TOOL_STYLE).toEqual({
      fontFamily: "sans-serif",
      fontSize: 16,
      fontWeight: "normal",
      fontStyle: "normal",
      textAlign: "left",
      opacity: 1,
    });

    const drawingFill = doodl.getStyle().fill;
    const shape = placeText(doodl, canvas, "Hello");
    expect(shape.type).toBe("text");
    expect(shape.fontFamily).toBe("sans-serif");
    expect(shape.fontSize).toBe(16);
    expect(shape.fontWeight).toBeUndefined();
    expect(shape.fontStyle).toBeUndefined();
    expect(shape.textAlign).toBe("left");
    // Colour follows the drawing fill; opacity is no longer the drawing's 0.3;
    // the drawing stroke does not outline the text.
    expect(shape.style).toEqual({
      ...DEFAULT_TEXT_STYLE,
      fill: drawingFill,
      fillOpacity: 1,
    });
  });

  test("new text uses the chosen family, size, weight, style and colour", () => {
    const { doodl, canvas } = create();
    doodl.setTextStyle({
      fontFamily: "serif",
      fontSize: 32,
      fontWeight: "bold",
      fontStyle: "italic",
      textAlign: "center",
      color: "#c00",
    });
    const shape = placeText(doodl, canvas, "Hello");
    expect(shape).toMatchObject({
      fontFamily: "serif",
      fontSize: 32,
      fontWeight: "bold",
      fontStyle: "italic",
      textAlign: "center",
    });
    expect(shape.style.fill).toBe("#c00");
    expect(shape.style.fillOpacity).toBe(1);
    expect(shape.style.stroke).toBe("none");
    expect(shape.style.strokeWidth).toBe(0);
  });

  test("opacity sets fillOpacity; color: undefined goes back to the drawing fill", () => {
    const { doodl, canvas } = create();
    doodl.setTextStyle({ color: "#0a0", opacity: 0.5 });
    expect(placeText(doodl, canvas, "a").style).toMatchObject({
      fill: "#0a0",
      fillOpacity: 0.5,
    });
    doodl.setTextStyle({ color: undefined });
    expect(doodl.getTextStyle()).not.toHaveProperty("color");
    // (clear of "a": a press on the selected text would move it, `selectionAdjustingTools`)
    expect(placeText(doodl, canvas, "b", [20, 120]).style.fill).toBe(doodl.getStyle().fill);
  });

  test("initialTextStyle sets the style; a later call merges over it", () => {
    const { doodl, canvas } = create({
      initialTextStyle: { fontFamily: "monospace", fontSize: 24 },
    });
    expect(doodl.getTextStyle()).toEqual({
      ...DEFAULT_TEXT_TOOL_STYLE,
      fontFamily: "monospace",
      fontSize: 24,
    });
    doodl.setTextStyle({ fontSize: 40 });
    const shape = placeText(doodl, canvas, "x");
    expect(shape.fontFamily).toBe("monospace");
    expect(shape.fontSize).toBe(40);
  });

  test("invalid values are ignored and opacity is clamped", () => {
    const { doodl } = create();
    doodl.setTextStyle({
      fontSize: -3,
      fontFamily: "  ",
      opacity: 7,
      fontWeight: "heavy" as never,
      textAlign: "justify" as never,
    });
    expect(doodl.getTextStyle()).toEqual({ ...DEFAULT_TEXT_TOOL_STYLE, opacity: 1 });
    doodl.setTextStyle({ opacity: -1 });
    expect(doodl.getTextStyle().opacity).toBe(0);
    doodl.setTextStyle({ fontSize: Number.NaN, fontWeight: 600 });
    expect(doodl.getTextStyle().fontSize).toBe(16);
    expect(doodl.getTextStyle().fontWeight).toBe(600);
  });

  test("fontWeight takes 1 to 1000 or normal/bold, nothing else", () => {
    const { doodl } = create();
    for (const bad of [0, -100, 1001, Number.NaN, Number.POSITIVE_INFINITY]) {
      doodl.setTextStyle({ fontWeight: bad });
      expect(doodl.getTextStyle().fontWeight).toBe("normal");
    }
    doodl.setTextStyle({ fontWeight: 1000 });
    expect(doodl.getTextStyle().fontWeight).toBe(1000);
    doodl.setTextStyle({ fontWeight: "bold" });
    expect(doodl.getTextStyle().fontWeight).toBe("bold");
  });

  test("textStyleChange fires only when the style changed", () => {
    const { doodl } = create();
    const seen: unknown[] = [];
    doodl.on("textStyleChange", (s) => seen.push(s));
    doodl.setTextStyle({});
    doodl.setTextStyle({ fontSize: 16 }); // already 16
    doodl.setTextStyle({ fontSize: -1 }); // ignored
    doodl.setTextStyle({ color: undefined }); // already unset
    expect(seen).toEqual([]);
    doodl.setTextStyle({ fontSize: 20 });
    doodl.setTextStyle({ fontSize: 20 });
    doodl.setTextStyle({ color: "#123" });
    doodl.setTextStyle({ color: undefined });
    expect(seen).toHaveLength(3);
  });

  test("getTextStyle returns a copy", () => {
    const { doodl } = create();
    doodl.getTextStyle().fontSize = 99;
    expect(doodl.getTextStyle().fontSize).toBe(16);
  });

  test("textStyleChange fires with the new style", () => {
    const { doodl } = create();
    const seen: unknown[] = [];
    doodl.on("textStyleChange", (s) => seen.push(s));
    doodl.setTextStyle({ fontFamily: "cursive" });
    expect(seen).toEqual([{ ...DEFAULT_TEXT_TOOL_STYLE, fontFamily: "cursive" }]);
  });

  test("setTextStyle changes no placed or selected shape and adds no undo entry", () => {
    const { doodl, canvas } = create();
    const placed = placeText(doodl, canvas, "Hello");
    doodl.select([placed.id]);
    const before = JSON.stringify(doodl.getShapes());
    const undoBefore = doodl.canUndo();
    const changes: unknown[] = [];
    doodl.on("shapesChange", (s) => changes.push(s));

    doodl.setTextStyle({ fontFamily: "serif", fontSize: 50, color: "#f0f" });

    expect(JSON.stringify(doodl.getShapes())).toBe(before);
    expect(doodl.getSelectedIds()).toEqual([placed.id]);
    expect(doodl.canUndo()).toBe(undoBefore);
    expect(changes).toEqual([]);
  });

  test("GENERIC_FONT_FAMILIES lists the generic families", () => {
    expect([...GENERIC_FONT_FAMILIES]).toEqual([
      "sans-serif",
      "serif",
      "monospace",
      "cursive",
      "system-ui",
    ]);
  });
});

describe("text extent follows the font", () => {
  test("a doubled fontSize through updateShape doubles the bounds and the hit area", () => {
    const { doodl, canvas } = create();
    // Long enough that doubling it reaches grid cells the first size did not
    const shape = placeText(doodl, canvas, "a line of text, 21 ch");
    const ctx = canvas.getContext("2d")!;
    const small = getShapeBounds(textOf(doodl, shape.id), ctx);

    // A point inside the doubled box, outside the original one
    const probe = { x: shape.x + small.width * 1.6, y: shape.y + small.height * 1.6 };
    click(canvas, probe.x, probe.y);
    expect(doodl.getSelectedIds()).toEqual([]);

    doodl.updateShape(shape.id, { fontSize: shape.fontSize * 2 } as never);
    const big = getShapeBounds(textOf(doodl, shape.id), ctx);
    expect(big.height).toBeCloseTo(small.height * 2);
    expect(big.width).toBeCloseTo(small.width * 2);

    click(canvas, probe.x, probe.y);
    expect(doodl.getSelectedIds()).toEqual([shape.id]);
  });

  for (const family of ["serif", "monospace", "cursive"]) {
    test(`${family}: the hit area is as wide as the text, and a click past its end misses`, () => {
      const { doodl, canvas } = create({ initialTextStyle: { fontFamily: family, fontSize: 20 } });
      const text = "twenty characters!!!";
      expect(text).toHaveLength(20);
      const shape = placeText(doodl, canvas, text, [30, 40]);
      const ctx = canvas.getContext("2d")!;

      ctx.font = `20px ${family}`;
      const measured = ctx.measureText(text).width;
      const bounds = getShapeBounds(shape, doodl["_view"].getMeasureContext());
      expect(Math.abs(bounds.width - measured) / measured).toBeLessThan(0.05);

      // The estimate (0.6 em per character) is right only for monospace
      const estimate = getShapeBounds(shape);
      if (family !== "monospace") {
        expect(Math.abs(estimate.width - measured) / measured).toBeGreaterThan(0.05);
      }

      doodl.select([]);
      const y = shape.y + bounds.height / 2;
      click(canvas, shape.x + measured + 10, y);
      expect(doodl.getSelectedIds()).toEqual([]);
      click(canvas, shape.x + measured - 4, y);
      expect(doodl.getSelectedIds()).toEqual([shape.id]);
    });
  }

  test("without a context the estimate is unchanged", () => {
    const shape = {
      id: "t",
      type: "text",
      text: "abcde",
      x: 0,
      y: 0,
      fontSize: 10,
      fontFamily: "serif",
      style: { ...DEFAULT_TEXT_STYLE },
    } as unknown as TextShape;
    expect(getShapeBounds(shape)).toEqual({ x: 0, y: 0, width: 30, height: 12 });
  });

  test("remeasureText drops cached widths, adds no undo entry and changes no shape", () => {
    const { doodl, canvas } = create();
    const shape = placeText(doodl, canvas, "abcdefghij");
    const measureCtx = doodl["_view"].getMeasureContext();
    const before = getShapeBounds(shape, measureCtx).width;

    // The font "loads": the same family now measures wider
    emOverride = { "sans-serif": 1 };
    expect(getShapeBounds(shape, measureCtx).width).toBe(before); // cached

    const snapshot = JSON.stringify(doodl.getShapes());
    const canUndo = doodl.canUndo();
    doodl.remeasureText();

    expect(getShapeBounds(shape, measureCtx).width).toBeCloseTo(160);
    expect(JSON.stringify(doodl.getShapes())).toBe(snapshot);
    expect(doodl.canUndo()).toBe(canUndo);

    // The hit area follows the new width
    doodl.select([]);
    click(canvas, shape.x + 150, shape.y + 5);
    expect(doodl.getSelectedIds()).toEqual([shape.id]);
  });
});

function textShapes(n: number, fontFamily = "serif"): TextShape[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `t${i}`,
    type: "text",
    text: `text number ${i}`,
    x: 10 + (i % 20) * 15,
    y: 10 + Math.floor(i / 20) * 2,
    fontSize: 14,
    fontFamily,
    style: { ...DEFAULT_TEXT_STYLE },
  })) as unknown as TextShape[];
}

describe("getShapeBounds used point-free", () => {
  test("shapes.map(getShapeBounds) works with text at index 1 and later", () => {
    const shapes = textShapes(4);
    // `map` passes (shape, index, array): the index must not be taken for a context
    const bounds = shapes.map(getShapeBounds);
    expect(bounds).toHaveLength(4);
    expect(bounds[3]).toEqual(getShapeBounds(shapes[3]!));
    expect(shapes.filter((s) => hitTestShape({ x: 12, y: 12 }, s)).length).toBeGreaterThan(0);
  });

  test("types: a context is accepted, a number is not", () => {
    const shape = textShapes(1)[0]!;
    const ctx = createCanvas().getContext("2d")!;
    getShapeBounds(shape);
    getShapeBounds(shape, ctx);
    getShapeBounds(shape, undefined);
    // @ts-expect-error an index is not a canvas context
    getShapeBounds(shape, 1);
    expect(textShapes(2).map(getShapeBounds)).toHaveLength(2);
  });

  test("maxWidth caps the measured width", () => {
    const { canvas } = create();
    const ctx = canvas.getContext("2d")!;
    const [shape] = textShapes(1);
    const wide = getShapeBounds(shape!, ctx).width;
    const capped = { ...shape!, id: "c", maxWidth: wide / 2 } as TextShape;
    expect(getShapeBounds(capped, ctx).width).toBeCloseTo(wide / 2);
    const loose = { ...shape!, id: "l", maxWidth: wide * 2 } as TextShape;
    expect(getShapeBounds(loose, ctx).width).toBeCloseTo(wide);
  });
});

describe("hit testing many texts", () => {
  test("after warm-up a hover scan of 2,000 texts measures nothing", () => {
    const { doodl } = create();
    const shapes = textShapes(2000);
    doodl.setShapes(shapes as never);
    const ctx = doodl["_view"].getMeasureContext();
    const scan = () =>
      findTopmostShapeAtPoint({ x: 390, y: 290 }, doodl.getShapes(), undefined, ctx);

    scan(); // warm-up
    const calls = measureCalls;
    let best = Infinity;
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      scan();
      best = Math.min(best, performance.now() - t0);
    }
    expect(measureCalls).toBe(calls); // widths come from memory
    // Loose, for slow CI: the real guard is the call count above
    expect(best).toBeLessThan(50);

    // A replaced shape is measured again; the rest still are not. Three, whatever the number of texts: the
    // drawing's own mark before and after the change (do its bounds change?), and the object getShapes() gives
    doodl.updateShape("t5", { fontSize: 30 } as never);
    scan();
    expect(measureCalls - calls).toBe(3);
  });

  test("a text edited in place and passed back is measured again", () => {
    const widthOf = (doodl: Doodl, id: string): number =>
      getShapeBounds(
        doodl.getShapes().find((s) => s.id === id)!,
        doodl["_view"].getMeasureContext()
      ).width;

    for (const load of ["setShapes", "setState", "importJSON"] as const) {
      const { doodl } = create();
      const shapes = textShapes(3);
      doodl.setShapes(shapes as never);
      const before = widthOf(doodl, "t1");

      // The host mutates the same object and hands it back
      shapes[1]!.text = shapes[1]!.text + " and some more";
      if (load === "setShapes") doodl.setShapes(shapes as never);
      if (load === "setState") doodl.setState({ ...doodl.getState(), shapes } as never);
      if (load === "importJSON") {
        doodl.importJSON(JSON.stringify({ shapes }));
      }

      expect(widthOf(doodl, "t1")).toBeGreaterThan(before);
    }
  });
});
