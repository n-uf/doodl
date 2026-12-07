// @vitest-environment jsdom
/**
 * Facade parity, part 9: what is drawn and what is hit, in CSS pixels, through
 * the public API only: the device-pixel-ratio cap, `minStrokePx`, and the hit
 * tolerance and handle size at scales 0.25, 1 and 4.
 *
 * jsdom has no canvas, so the 2D context RECORDS what it is asked to do (the
 * transform scale, the stroke widths, the handle squares), and a frame is
 * driven through `render()` plus the animation frame the render loop waits for
 * (a hand-run `requestAnimationFrame` queue). Nothing reaches into a private
 * member: the older files that pin the same rules
 * (`max-device-pixel-ratio.test.ts`, `screen-constant-hit.test.ts`) read
 * `_renderDriver` or call `hitTestShape` and `SelectController` directly, so
 * they cannot run against another facade; this file can.
 *
 * Rules pinned (as the code does them today):
 *   - the buffer is `round(css size * min(display ratio, cap))`; the CSS size,
 *     the pointer input and the shapes do not follow the cap;
 *   - a stroke never DRAWS thinner than `minStrokePx` CSS px, and hit tests use
 *     the drawn width; the stored `strokeWidth` and the saved state are untouched;
 *   - a click 4 px from a thin stroke hits and 10 px misses, at every scale;
 *     selection handles are 9 px on screen and grabbed from 5 px beyond them.
 */

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { click, hover, dblclick, make, press, shape, useRig } from "./harness";

useRig();

const SCALES = [0.25, 1, 4];

interface Recorded {
  /** the scale of each setTransform */
  transforms: number[];
  /** lineWidth at each stroke() */
  strokes: number[];
  /** [w, h] of each fillRect while the fill was white (the selection handles) */
  handleFills: Array<[number, number]>;
}

function recordingContext(rec: Recorded): CanvasRenderingContext2D {
  const state: Record<string, unknown> = { lineWidth: 1, fillStyle: "" };
  const fns = new Map<string, unknown>();
  return new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop in state) return state[prop];
        if (prop === "getTransform") return () => ({ a: 1, d: 1 });
        if (prop === "measureText") return (text: string) => ({ width: String(text).length * 8 });
        if (prop === "setTransform") return (a: number) => void rec.transforms.push(a);
        if (prop === "stroke") return () => void rec.strokes.push(state.lineWidth as number);
        if (prop === "fillRect") {
          return (_x: number, _y: number, w: number, h: number) => {
            if (String(state.fillStyle).toLowerCase() === "#ffffff") rec.handleFills.push([w, h]);
          };
        }
        if (!fns.has(prop)) fns.set(prop, () => undefined);
        return fns.get(prop);
      },
      set(_t, prop: string, value) {
        state[prop] = value;
        return true;
      },
    }
  ) as unknown as CanvasRenderingContext2D;
}

/** The animation frames the render loop asked for, run by hand */
let frames: Array<() => void> = [];

function setDpr(value: number): void {
  Object.defineProperty(window, "devicePixelRatio", { value, configurable: true });
}

beforeEach(() => {
  frames = [];
  // (registered after useRig's own stub, so this one wins; useRig puts the globals back)
  vi.stubGlobal("requestAnimationFrame", (cb: () => void) => frames.push(cb));
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
});

afterEach(() => {
  setDpr(1);
});

function rig(options: Parameters<typeof make>[0] = {}): ReturnType<typeof make> & { rec: Recorded; frame(): void } {
  const rec: Recorded = { transforms: [], strokes: [], handleFills: [] };
  const made = make({ initialTool: "select", ...options }, undefined, undefined, recordingContext(rec));
  return {
    ...made,
    rec,
    /** ask for a frame through the public API and let the loop paint it; what was recorded before is dropped */
    frame(): void {
      rec.transforms.length = 0;
      rec.strokes.length = 0;
      rec.handleFills.length = 0;
      made.doodl.render();
      const pending = frames;
      frames = [];
      pending.forEach((run) => run());
    },
  };
}

const W = 400;
const H = 300;

describe("frames on demand (stage 6, point 6)", () => {
  /** runs the frames asked for so far; returns how many there were */
  const flush = (): number => {
    const pending = frames;
    frames = [];
    pending.forEach((run) => run());
    return pending.length;
  };

  test("an idle canvas asks for no frame; a change asks for one, and changes before it share it", () => {
    const { doodl } = rig();
    flush();
    expect(flush()).toBe(0);
    doodl.addShape({ id: "a", type: "rect", x: 10, y: 10, width: 50, height: 40, style: {} } as never);
    doodl.select(["a"]);
    doodl.render();
    expect(flush()).toBe(1);
    expect(flush()).toBe(0);
  });

  test("after destroy no frame is asked for", () => {
    const { doodl } = rig();
    flush();
    doodl.destroy();
    // (a frame asked for during destroy is cancelled by it; this file's cancel stub keeps it in the queue)
    const atDestroy = frames.length;
    doodl.render();
    doodl.setScale(2);
    expect(frames).toHaveLength(atDestroy);
  });
});

describe("the device pixel ratio cap (performanceConfig.rendering.maxDevicePixelRatio)", () => {
  const capped = (max: number | undefined, scale = 1): ReturnType<typeof rig> =>
    rig({ scale, performanceConfig: max === undefined ? undefined : { rendering: { maxDevicePixelRatio: max } } });

  test("by default the display's ratio sizes the buffer and scales the context, times the render scale", () => {
    setDpr(3);
    const { canvas, rec, frame } = capped(undefined, 2);
    expect([canvas.width, canvas.height]).toEqual([W * 3, H * 3]);
    frame();
    expect(rec.transforms[0]).toBe(6);
  });

  test("a cap below the display's ratio sizes the buffer and scales the context by the cap; the CSS size does not change", () => {
    setDpr(3);
    const { canvas, rec, frame } = capped(1.5, 2);
    expect([canvas.width, canvas.height]).toEqual([W * 1.5, H * 1.5]);
    expect([canvas.style.width, canvas.style.height]).toEqual([`${W}px`, `${H}px`]);
    frame();
    expect(rec.transforms[0]).toBe(3);
  });

  test("a cap above the display's ratio changes nothing", () => {
    setDpr(2);
    const { canvas } = capped(4);
    expect(canvas.width).toBe(W * 2);
  });

  test("setDimensions keeps the cap, and the CSS size is the one asked for", () => {
    setDpr(3);
    const { canvas, doodl } = capped(1);
    doodl.setDimensions(800, 500);
    expect([canvas.width, canvas.height]).toEqual([800, 500]);
    expect([canvas.style.width, canvas.style.height]).toEqual(["800px", "500px"]);
  });

  test("setMaxDevicePixelRatio changes the cap of a live instance and leaves the shapes, the selection and the history alone", () => {
    setDpr(3);
    const { canvas, doodl, log } = capped(undefined);
    doodl.addShape({ id: "a", type: "rect", x: 50, y: 50, width: 100, height: 80, style: {} } as never);
    doodl.select(["a"]);
    log.clear();
    expect(canvas.width).toBe(W * 3);

    doodl.setMaxDevicePixelRatio(1);
    expect([canvas.width, canvas.height]).toEqual([W, H]);
    expect(canvas.style.width).toBe(`${W}px`);
    expect(doodl.getAllShapes().map((s) => s.id)).toEqual(["a"]);
    expect(doodl.getSelectedIds()).toEqual(["a"]);
    expect(doodl.canUndo()).toBe(true);
    expect(log.events).toEqual([]);

    doodl.setMaxDevicePixelRatio(undefined);
    expect(canvas.width).toBe(W * 3);
  });

  test("a cap that is not a positive finite number is no cap", () => {
    setDpr(3);
    const { canvas, doodl } = capped(1);
    for (const bad of [0, -2, Number.NaN, Number.POSITIVE_INFINITY]) {
      doodl.setMaxDevicePixelRatio(1);
      expect(canvas.width).toBe(W);
      doodl.setMaxDevicePixelRatio(bad);
      expect(canvas.width, String(bad)).toBe(W * 3);
    }
  });

  test("pointer input is in CSS px whatever the cap: the same drag makes the same shape", () => {
    setDpr(3);
    for (const max of [undefined, 1]) {
      const { doodl, canvas } = capped(max);
      doodl.setTool("rect");
      canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 50, clientY: 50, bubbles: true }));
      window.dispatchEvent(new MouseEvent("mousemove", { clientX: 150, clientY: 120 }));
      window.dispatchEvent(new MouseEvent("mouseup", { clientX: 150, clientY: 120 }));
      expect(doodl.getAllShapes()[0], String(max)).toMatchObject({ x: 50, y: 50, width: 100, height: 70 });
    }
  });
});

describe("minStrokePx: a floor of what is drawn, in CSS px, and nothing else", () => {
  const thin = { id: "t", type: "rect", x: 100, y: 100, width: 300, height: 200, style: { stroke: "#000", strokeWidth: 1, fill: "none" } };

  test("with the default (none) the stroke is drawn as stored", () => {
    const { doodl, frame, rec } = rig({ scale: 0.1 });
    doodl.setShapes([thin as never]);
    frame();
    expect(rec.strokes).toEqual([1]);
  });

  test("a stroke never draws thinner than minStrokePx on screen (the line width is in shape units under dpr * scale)", () => {
    const { doodl, frame, rec } = rig({ scale: 0.1, minStrokePx: 1 });
    doodl.setShapes([thin as never]);
    frame();
    expect(rec.strokes.length).toBeGreaterThan(0);
    for (const width of rec.strokes) expect(width * 0.1).toBeGreaterThanOrEqual(1 - 1e-9);
  });

  test("setMinStrokePx changes the floor of a live instance, and 0, undefined or a bad value removes it", () => {
    const { doodl, frame, rec } = rig({ scale: 0.1 });
    doodl.setShapes([thin as never]);
    doodl.setMinStrokePx(2);
    frame();
    for (const width of rec.strokes) expect(width * 0.1).toBeGreaterThanOrEqual(2 - 1e-9);
    for (const none of [undefined, 0, -1, Number.NaN]) {
      doodl.setMinStrokePx(2);
      doodl.setMinStrokePx(none);
      frame();
      expect(rec.strokes, String(none)).toEqual([1]);
    }
  });

  test("it is display only: the stored strokeWidth and the saved state do not change", () => {
    const { doodl } = rig({ scale: 0.1, minStrokePx: 3 });
    doodl.setShapes([thin as never]);
    expect((shape(doodl, "t").style as { strokeWidth: number }).strokeWidth).toBe(1);
    expect(JSON.parse(doodl.exportJSON()).shapes[0].style.strokeWidth).toBe(1);
  });

  test("a screenSpaceStroke keeps its own width", () => {
    const { doodl, frame, rec } = rig({ scale: 0.1, minStrokePx: 5 });
    doodl.setShapes([{ ...thin, style: { ...thin.style, screenSpaceStroke: true } } as never]);
    frame();
    expect(rec.strokes.length).toBeGreaterThan(0);
    for (const width of rec.strokes) expect(width * 0.1).toBeCloseTo(1, 6);
  });

  test("hit tests use the floored width: a click 14 px from a thin line misses, and hits with a 20 px floor", () => {
    const line = { id: "line", type: "freehand", points: [{ x: 100, y: 200 }, { x: 300, y: 200 }], closed: false, style: { stroke: "#000", strokeWidth: 1, fill: "none" } };
    const { doodl, canvas } = rig();
    doodl.setShapes([line as never]);
    click(canvas, 200, 214);
    expect(doodl.getSelectedIds()).toEqual([]);

    doodl.setMinStrokePx(20); // 10 px each side, and the 6 px tolerance beyond
    click(canvas, 200, 214);
    expect(doodl.getSelectedIds()).toEqual(["line"]);
  });
});

describe("hit tolerance and handles are constant in CSS px, at scales 0.25, 1 and 4", () => {
  /** a horizontal freehand line from screen x 100 to 300 at screen y 200 */
  const line = (scale: number, style: Record<string, unknown>): never =>
    ({
      id: "line",
      type: "freehand",
      points: [
        { x: 100 / scale, y: 200 / scale },
        { x: 300 / scale, y: 200 / scale },
      ],
      closed: false,
      style,
    }) as never;
  /** a rect at screen (100,100), 200 x 100 */
  const box = (scale: number): never =>
    ({ id: "r", type: "rect", x: 100 / scale, y: 100 / scale, width: 200 / scale, height: 100 / scale, style: { stroke: "#000", strokeWidth: 2, fill: "#f00" } }) as never;

  for (const scale of SCALES) {
    test(`at scale ${scale}: 4 px from a thin line hits and 10 px misses`, () => {
      const { doodl, canvas } = rig({ scale });
      doodl.setShapes([line(scale, { stroke: "#000", strokeWidth: 1, fill: "none" })]);
      click(canvas, 200, 204);
      expect(doodl.getSelectedIds()).toEqual(["line"]);
      doodl.deselectAll();
      click(canvas, 200, 210);
      expect(doodl.getSelectedIds()).toEqual([]);
    });

    test(`at scale ${scale}: a thick stroke (40 px on screen) is hit along its whole width`, () => {
      const { doodl, canvas } = rig({ scale });
      doodl.setShapes([line(scale, { stroke: "#000", strokeWidth: 40 / scale, fill: "none" })]);
      click(canvas, 200, 219);
      expect(doodl.getSelectedIds()).toEqual(["line"]);
    });

    test(`at scale ${scale}: a screenSpaceStroke 20 px wide is hit 12 px out and not 30 px out`, () => {
      const { doodl, canvas } = rig({ scale });
      doodl.setShapes([line(scale, { stroke: "#000", strokeWidth: 20, fill: "none", screenSpaceStroke: true })]);
      click(canvas, 200, 212);
      expect(doodl.getSelectedIds()).toEqual(["line"]);
      doodl.deselectAll();
      click(canvas, 200, 230);
      expect(doodl.getSelectedIds()).toEqual([]);
    });

    test(`at scale ${scale}: the drawn selection handles are 9 px on screen`, () => {
      const { doodl, frame, rec } = rig({ scale });
      doodl.setShapes([box(scale)]);
      doodl.select(["r"]);
      frame();
      expect(rec.handleFills).toHaveLength(8);
      for (const [w, h] of rec.handleFills) {
        expect(w * scale).toBeCloseTo(9, 6);
        expect(h * scale).toBeCloseTo(9, 6);
      }
    });

    test(`at scale ${scale}: a click 8 px outside a corner grabs the handle (the selection stays), 12 px does not (it clears)`, () => {
      const { doodl, canvas } = rig({ scale });
      doodl.setShapes([box(scale)]);
      doodl.select(["r"]);
      click(canvas, 100 - 8, 100 - 8);
      expect(doodl.getSelectedIds()).toEqual(["r"]);
      click(canvas, 100 - 12, 100 - 12);
      expect(doodl.getSelectedIds()).toEqual([]);
    });

    test(`at scale ${scale}: in vertex editing a vertex is grabbed 7 px out and not 10 (Delete takes the hovered vertex, else the shape)`, () => {
      const square = (): never =>
        ({
          id: "p",
          type: "polygon",
          points: [
            { x: 100 / scale, y: 100 / scale },
            { x: 300 / scale, y: 100 / scale },
            { x: 300 / scale, y: 250 / scale },
            { x: 100 / scale, y: 250 / scale },
          ],
          closed: true,
          style: { stroke: "#000", strokeWidth: 2, fill: "#f00" },
        }) as never;
      for (const [out, vertexRemoved] of [[7, true], [10, false]] as const) {
        const { doodl, canvas } = rig({ scale });
        doodl.setShapes([square()]);
        doodl.select(["p"]);
        dblclick(canvas, 200, 100); // vertex editing
        hover(canvas, 100 - out, 100);
        expect(press(document.body, "Delete"), `${out} px`).toBe(true);
        if (vertexRemoved) expect(shape(doodl, "p").points).toHaveLength(3);
        else expect(doodl.getAllShapes()).toEqual([]);
      }
    });
  }
});
