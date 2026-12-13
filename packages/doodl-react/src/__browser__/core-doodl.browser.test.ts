/**
 * `createCoreDoodl` in a real page (real Chromium, real touch, keys and text):
 *
 * - whichever parts it has, a drawing looks the same and is saved the same, highlights, marker
 *   settings and late web fonts included;
 * - each part alone does its job, and without it the page gets the touch, the key or the text;
 * - the words under a shape are stored without the highlighter.
 *
 * Touch is CDP `Input.dispatchTouchEvent` with touch emulation on, so the pointer events and the
 * scrolling are the browser's own.
 */

/// <reference types="@vitest/browser/providers/playwright" />

import {
  createCoreDoodl,
  createDoodl,
  keyboardInput,
  registerBuiltinShapes,
  resetMarkerSettings,
  setMarkerSettings,
  textHighlighter,
  touchInput,
  type CoreDoodl,
  type CoreDoodlOptions,
  type DoodlPart,
  type DrawShape,
} from "@n-uf/doodl";
import { cdp, userEvent } from "@vitest/browser/context";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

registerBuiltinShapes();

const W = 600;
const H = 400;
const TEXT = "alpha beta gamma delta";

let host: HTMLDivElement;
let layer: HTMLElement;
let canvas: HTMLCanvasElement;
let open: CoreDoodl[];

const frames = async (n = 4): Promise<void> => {
  for (let i = 0; i < n; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
  await new Promise((resolve) => setTimeout(resolve, 50));
};

const newCanvas = (): HTMLCanvasElement => {
  const made = document.createElement("canvas");
  made.width = W;
  made.height = H;
  made.style.cssText = "position:absolute;left:0;top:0";
  return made;
};

/** A box of 300 px that scrolls over a taller page, with a line of text under the canvas */
beforeEach(() => {
  open = [];
  host = document.createElement("div");
  host.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:300px;overflow:auto`;
  host.innerHTML = `<div style="position:relative;width:${W}px;height:${H + 900}px">
    <div data-layer style="position:absolute;left:0;top:0;width:${W}px;height:${H}px">
      <p style="position:absolute;left:40px;top:60px;margin:0;font:16px monospace;white-space:pre">${TEXT}</p>
    </div></div>`;
  layer = host.querySelector<HTMLElement>("[data-layer]")!;
  canvas = newCanvas();
  host.firstElementChild!.append(canvas);
  document.body.append(host);
});

afterEach(() => {
  for (const doodl of open) doodl.destroy();
  host.remove();
  getSelection()?.removeAllRanges();
  resetMarkerSettings();
});

function core(parts: DoodlPart[], options: CoreDoodlOptions = {}, on = canvas): CoreDoodl {
  const doodl = createCoreDoodl(on, { ...options, parts });
  open.push(doodl);
  return doodl;
}

// =============================================================================
// A drawing looks and is saved the same
// =============================================================================

const style = { stroke: "#1a5", strokeWidth: 3, fill: "#fc0", fillOpacity: 0.5 };
/** One of every shape type; the two highlights overlap, and one shape is turned */
const DRAWING = [
  { id: "r", type: "rect", x: 20, y: 20, width: 90, height: 50, rotation: 15, style },
  { id: "e", type: "ellipse", cx: 200, cy: 60, rx: 50, ry: 30, style },
  { id: "p", type: "polygon", points: [{ x: 300, y: 20 }, { x: 380, y: 50 }, { x: 320, y: 100 }], closed: true, style },
  { id: "f", type: "freehand", points: [{ x: 20, y: 130 }, { x: 60, y: 180 }, { x: 120, y: 120 }], style },
  { id: "t", type: "text", x: 160, y: 170, text: "fjord Qy", fontSize: 30, fontFamily: "serif", style: { fill: "#036" } },
  { id: "g", type: "region", rects: [{ x: 320, y: 130, width: 70, height: 40 }], style },
  { id: "h1", type: "text-highlight", rects: [{ x: 30, y: 230, width: 120, height: 24 }], text: "one", style: { fill: "#fc0", fillOpacity: 0.5 } },
  { id: "h2", type: "text-highlight", rects: [{ x: 100, y: 236, width: 120, height: 24 }], text: "two", style: { fill: "#0cf", fillOpacity: 0.5 } },
] as unknown as DrawShape[];

const pixels = (of: HTMLCanvasElement): Uint8ClampedArray =>
  of.getContext("2d")!.getImageData(0, 0, of.width, of.height).data;
const differ = (a: HTMLCanvasElement, b: HTMLCanvasElement): number => {
  const [p, q] = [pixels(a), pixels(b)];
  expect(p.length).toBe(q.length);
  let count = 0;
  for (let i = 0; i < p.length; i++) if (p[i] !== q[i]) count++;
  return count;
};
const painted = (of: HTMLCanvasElement): number => pixels(of).filter((v, i) => i % 4 === 3 && v > 0).length;
const saved = (doodl: CoreDoodl): unknown => (JSON.parse(doodl.exportJSON()) as { shapes: unknown }).shapes;

/** The same steps on a core doodl without parts, one with all three, and a complete one */
function three(): { doodls: CoreDoodl[]; canvases: HTMLCanvasElement[]; same: (what: string) => Promise<void> } {
  const canvases = [newCanvas(), newCanvas(), newCanvas()];
  host.firstElementChild!.append(...canvases);
  const complete = createDoodl(canvases[2]!);
  open.push(complete);
  const doodls = [
    core([], {}, canvases[0]),
    core([keyboardInput(), touchInput(), textHighlighter()], {}, canvases[1]),
    complete,
  ];
  return {
    doodls,
    canvases,
    same: async (what) => {
      await frames();
      for (const i of [1, 2]) {
        expect(differ(canvases[0]!, canvases[i]!), `${what}: pixels`).toBe(0);
        expect(saved(doodls[0]!), `${what}: shapes`).toEqual(saved(doodls[i]!));
      }
    },
  };
}

describe("a drawing with and without parts", () => {
  it("looks the same and is saved the same, at each step", async () => {
    const { doodls, canvases, same } = three();
    const step = async (what: string, act: (doodl: CoreDoodl) => void): Promise<void> => {
      for (const doodl of doodls) act(doodl);
      await same(what);
    };
    await step("set", (d) => d.setShapes(DRAWING));
    expect(saved(doodls[0]!)).toHaveLength(DRAWING.length);
    const all = painted(canvases[0]!);
    expect(all).toBeGreaterThan(5000);
    await step("a highlight changed", (d) =>
      d.updateShape("h2", { rects: [{ x: 100, y: 300, width: 200, height: 30 }] } as Partial<DrawShape>)
    );
    await step("selected", (d) => d.select(["h1", "r"]));
    await step("scaled", (d) => d.setScale(0.75));
    await step("a highlight gone", (d) => d.removeShape("h1"));
    await step("undone", (d) => void d.undo());
    expect(saved(doodls[0]!)).toHaveLength(DRAWING.length);
  });

  it("new marker settings show on highlights that were painted before them", async () => {
    const { doodls, canvases, same } = three();
    for (const doodl of doodls) doodl.setShapes(DRAWING);
    await same("before");
    setMarkerSettings({ glowExpand: 40, glowOpacity: 0.9 });
    const before = painted(canvases[0]!);
    // another shape changes, far from both highlights: what it repaints is not enough
    for (const doodl of doodls) doodl.updateShape("e", { cx: 210 } as Partial<DrawShape>);
    await same("after");
    expect(painted(canvases[0]!)).toBeGreaterThan(before);
  });

  it("a web font that loads later has its text painted again", async () => {
    core([]).setShapes(DRAWING);
    await frames();
    let cleared = 0;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect = (...args) => {
      cleared++;
      CanvasRenderingContext2D.prototype.clearRect.apply(ctx, args);
    };
    await frames();
    expect(cleared, "idle").toBe(0);
    document.fonts.dispatchEvent(new Event("loadingdone"));
    await frames();
    expect(cleared).toBeGreaterThan(0);
  });
});

// =============================================================================
// Each part alone, and without it
// =============================================================================

interface Pt {
  x: number;
  y: number;
}
type Cdp = ReturnType<typeof cdp>;
let session: Cdp;
const emulateTouch = (enabled: boolean): Promise<unknown> =>
  session.send("Emulation.setTouchEmulationEnabled", { enabled, maxTouchPoints: 2 });
beforeAll(() => {
  session = cdp();
});
afterAll(() => emulateTouch(false));

/** Canvas coordinates to the main frame's viewport (the test runs in an iframe) */
function toViewport([x, y]: [number, number]): Pt {
  const r = canvas.getBoundingClientRect();
  const frame = window.frameElement?.getBoundingClientRect();
  const k = frame ? frame.width / window.innerWidth : 1;
  return { x: (frame?.left ?? 0) + (r.left + x) * k, y: (frame?.top ?? 0) + (r.top + y) * k };
}
const between = (a: Pt, b: Pt, steps: number): Pt[] =>
  [...Array(steps).keys()].map((i) => ({
    x: a.x + ((b.x - a.x) * (i + 1)) / steps,
    y: a.y + ((b.y - a.y) * (i + 1)) / steps,
  }));

async function finger(a: [number, number], b: [number, number]): Promise<void> {
  await emulateTouch(true);
  const [from, to] = [toViewport(a), toViewport(b)];
  const send = (type: string, at?: Pt): Promise<unknown> =>
    session.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [{ ...at, id: 1 }] : [] } as never);
  await send("touchStart", from);
  for (const at of between(from, to, 10)) {
    await send("touchMove", at);
    await new Promise((resolve) => setTimeout(resolve, 16));
  }
  await send("touchEnd");
  await frames();
  await emulateTouch(false);
}

async function mouse(a: [number, number], b: [number, number]): Promise<void> {
  await emulateTouch(false);
  const [from, to] = [toViewport(a), toViewport(b)];
  const send = (type: string, at: Pt, buttons: number): Promise<unknown> =>
    session.send("Input.dispatchMouseEvent", { type, ...at, button: "left", buttons, clickCount: 1 } as never);
  await session.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...from });
  await send("mousePressed", from, 1);
  for (const at of between(from, to, 8)) await send("mouseMoved", at, 1);
  await send("mouseReleased", to, 0);
  await frames();
}

/** The middle of character `i` of the line of text, in canvas coordinates, or its left edge */
function at(i: number): [number, number] {
  const node = layer.querySelector("p")!.firstChild!;
  const range = document.createRange();
  range.setStart(node, i);
  range.setEnd(node, i + 1);
  const [r, c] = [range.getBoundingClientRect(), canvas.getBoundingClientRect()];
  return [r.left - c.left + 1, r.top - c.top + r.height / 2];
}

/** Ctrl+Z on the page, and whether someone took it */
async function ctrlZ(): Promise<boolean> {
  let taken: boolean | null = null;
  const look = (e: KeyboardEvent): void => void (e.key === "z" && (taken = e.defaultPrevented));
  window.addEventListener("keydown", look);
  await userEvent.keyboard("{Control>}z{/Control}");
  window.removeEventListener("keydown", look);
  expect(taken, "the key arrived").not.toBeNull();
  return taken!;
}

const types = (doodl: CoreDoodl): string[] => doodl.getShapes().map((s) => s.type);

describe("touchInput()", () => {
  it("alone: a finger draws, and the page does not scroll", async () => {
    const doodl = core([touchInput()], { initialTool: "rect" });
    await finger([300, 250], [380, 100]);
    expect(types(doodl)).toEqual(["rect"]);
    expect(host.scrollTop).toBe(0);
    expect(await ctrlZ(), "a key is the page's").toBe(false);
    expect(types(doodl)).toEqual(["rect"]);
  });

  it("without it the page scrolls under the finger, and nothing is drawn", async () => {
    const doodl = core([keyboardInput(), textHighlighter()], { initialTool: "rect" });
    await finger([300, 250], [300, 100]);
    expect(host.scrollTop).toBeGreaterThan(50);
    expect(types(doodl)).toEqual([]);
    expect(canvas.style.touchAction).toBe("");
  });
});

describe("keyboardInput()", () => {
  for (const [name, parts, takes] of [
    ["alone: the doodl takes Ctrl+Z and undoes", () => [keyboardInput()], true],
    ["without it the key is the page's", () => [touchInput(), textHighlighter()], false],
  ] as const) {
    it(name, async () => {
      const doodl = core(parts(), { initialTool: "rect" });
      await mouse([300, 100], [380, 160]);
      expect(types(doodl)).toEqual(["rect"]);
      expect(await ctrlZ()).toBe(takes);
      expect(types(doodl)).toEqual(takes ? [] : ["rect"]);
    });
  }
});

describe("textHighlighter()", () => {
  it("alone: the mouse highlights text and erases it, a finger does not", async () => {
    const doodl = core([textHighlighter()], { initialTool: "text-highlight", textLayer: layer });
    await mouse(at(6), at(16));
    expect(doodl.getShapes()).toMatchObject([{ type: "text-highlight", text: "beta gamma" }]);

    await finger(at(0), [at(5)[0], at(5)[1] - 55]);
    expect(types(doodl)).toEqual(["text-highlight"]);
    host.scrollTop = 0;

    doodl.setTool("text-unhighlight");
    await mouse(at(5), at(17));
    expect(types(doodl)).toEqual([]);
    expect(doodl.undo()).toBe(true);
    expect(types(doodl)).toEqual(["text-highlight"]);
  });

  it("with touchInput() a finger highlights too", async () => {
    const doodl = core([touchInput(), textHighlighter()], { initialTool: "text-highlight", textLayer: layer });
    await finger(at(6), at(16));
    expect(doodl.getShapes()).toMatchObject([{ type: "text-highlight", text: "beta gamma" }]);
    expect(host.scrollTop).toBe(0);
  });

  it("without it a shape drawn over text still stores the words under it", async () => {
    const doodl = core([], { initialTool: "rect", textLayer: layer });
    const [[left, middle], [right]] = [at(6), at(10)];
    await mouse([left - 4, middle - 14], [right + 1, middle + 14]);
    expect(doodl.getShapes()).toMatchObject([{ type: "rect", text: "beta" }]);

    // and one that is moved onto other words stores those
    doodl.setTool("select");
    doodl.updateShape(doodl.getShapes()[0]!.id, { style: { fill: "#fc0", fillOpacity: 0.3 } });
    await mouse(at(7), at(19));
    expect(doodl.getShapes()).toMatchObject([{ type: "rect", text: "delta" }]);

    doodl.clearTextLayer();
    expect(doodl.hasTextLayer()).toBe(false);
  });
});
