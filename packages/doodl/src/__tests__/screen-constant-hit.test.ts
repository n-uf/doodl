// @vitest-environment jsdom
/**
 * C10: hit tolerance, handles and the stroke floor are in CSS pixels on screen,
 * at any scale. The instance divides them by its render scale where it uses
 * them. jsdom has no canvas, so the 2D context records what is drawn.
 */

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { DEFAULT_HIT_TOLERANCE, HANDLE_HIT_TOLERANCE, HANDLE_SIZE } from "../config";
import { Doodl } from "../doodl";
import { SpatialIndex } from "../drivers";
import { hitTestShape } from "../shapes/common/dispatch";
import type { DrawShape } from "../shapes/common/registry";
import { SelectController } from "../shapes/select/controller";
import { getHandlePositions, hitTestHandle } from "../shapes/select/selection-ui";
import { registerBuiltinShapes } from "../shapes/register-builtins";

const W = 600;
const H = 400;
const SCALES = [0.25, 1, 4];

interface Recorded {
  /** lineWidth at each stroke() */
  strokes: number[];
  /** [w, h] of each fillRect while the fill was white (the handles) */
  handleFills: Array<[number, number]>;
  /** the last setTransform scale */
  transformScale: number;
}

function recordingContext(rec: Recorded): CanvasRenderingContext2D {
  const state: Record<string, unknown> = { lineWidth: 1, fillStyle: "" };
  const fns = new Map<string, unknown>();
  return new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop in state) return state[prop];
        if (prop === "getTransform") return () => ({ a: rec.transformScale, d: rec.transformScale });
        if (prop === "measureText") return () => ({ width: 0 });
        if (prop === "setTransform") {
          return (a: number) => {
            rec.transformScale = a;
          };
        }
        if (prop === "stroke") {
          return () => {
            rec.strokes.push(state.lineWidth as number);
          };
        }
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

function createCanvas(rec: Recorded): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  canvas.getContext = (() => recordingContext(rec)) as unknown as typeof canvas.getContext;
  canvas.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: W, bottom: H, width: W, height: H, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  document.body.appendChild(canvas);
  return canvas;
}

const instances: Doodl[] = [];

function make(options: ConstructorParameters<typeof Doodl>[1] = {}): {
  doodl: Doodl;
  canvas: HTMLCanvasElement;
  rec: Recorded;
} {
  const rec: Recorded = { strokes: [], handleFills: [], transformScale: 1 };
  const canvas = createCanvas(rec);
  const doodl = new Doodl(canvas, { initialTool: "select", ...options });
  instances.push(doodl);
  // Frames run by hand: `render()` asks for one and paints it at once, so the
  // recorded calls are the ones of exactly that frame.
  const render = doodl.render.bind(doodl);
  doodl.render = () => {
    render();
    for (const frame of frames.splice(0)) frame(0);
  };
  return { doodl, canvas, rec };
}

/** The animation frames asked for */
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
});

/** A click at screen coordinates (CSS px on the canvas) */
const click = (canvas: HTMLCanvasElement, x: number, y: number): void => {
  canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: x, clientY: y, bubbles: true }));
  window.dispatchEvent(new MouseEvent("mouseup", { clientX: x, clientY: y }));
};

/** A horizontal freehand line from screen x 100 to 400 at screen y 200 */
function line(scale: number, style: Record<string, unknown>): never {
  return {
    id: "line",
    type: "freehand",
    points: [
      { x: 100 / scale, y: 200 / scale },
      { x: 400 / scale, y: 200 / scale },
    ],
    closed: false,
    style,
  } as never;
}

describe("stroke hit tolerance is constant on screen", () => {
  for (const scale of SCALES) {
    test(`at scale ${scale}: 4 px from a thin line hits, 10 px misses`, () => {
      const { doodl, canvas } = make({ scale });
      doodl.setShapes([line(scale, { stroke: "#000", strokeWidth: 1, fill: "none" })]);

      click(canvas, 250, 200 + 4);
      expect(doodl.getSelectedIds()).toEqual(["line"]);

      doodl.select([]);
      click(canvas, 250, 200 + 10);
      expect(doodl.getSelectedIds()).toEqual([]);
    });
  }

  test("the shared constant is 6 CSS px", () => {
    expect(DEFAULT_HIT_TOLERANCE).toBe(6);
  });

  for (const scale of SCALES) {
    test(`at scale ${scale}: a thick stroke is hit along its whole width`, () => {
      const { doodl, canvas } = make({ scale });
      // 40 CSS px wide on screen: 40 / scale units
      doodl.setShapes([line(scale, { stroke: "#000", strokeWidth: 40 / scale, fill: "none" })]);

      click(canvas, 250, 200 + 19); // inside the stroke, past the tolerance
      expect(doodl.getSelectedIds()).toEqual(["line"]);
    });
  }

  test("a stroke across a spatial index cell edge is still a candidate at a small scale", () => {
    // The line is in the 100-unit cell row 3 (y = 396); the click is in row 4
    // (y = 404), 8 units from the line: inside the 24-unit tolerance at scale 0.25.
    const { doodl, canvas } = make({ scale: 0.25 });
    doodl.setShapes([
      {
        id: "line",
        type: "freehand",
        points: [
          { x: 0, y: 396 },
          { x: 2000, y: 396 },
        ],
        closed: false,
        style: { stroke: "#000", strokeWidth: 1, fill: "none" },
      } as never,
    ]);
    click(canvas, 50, 101); // shape (200, 404)
    expect(doodl.getSelectedIds()).toEqual(["line"]);
  });

  // The indexed bounds are the geometry; a thick stroke reaches half its drawn
  // width past them, across a 100-unit cell edge. The line is in cell row 0
  // (y = 96); the click is on the visible stroke, in row 1.
  for (const scale of [0.5, 1, 2]) {
    test(`at scale ${scale}: a click on a thick scaled stroke across a cell edge selects it`, () => {
      const { doodl, canvas } = make({ scale });
      doodl.setShapes([
        {
          id: "line",
          type: "freehand",
          points: [
            { x: 20, y: 96 },
            { x: 250, y: 96 },
          ],
          closed: false,
          style: { stroke: "#000", strokeWidth: 30, fill: "none" }, // 15 units each side
        } as never,
      ]);
      click(canvas, 100 * scale, 109 * scale); // 13 units below the centre: on the stroke
      expect(doodl.getSelectedIds()).toEqual(["line"]);
    });

    test(`at scale ${scale}: a click on a thick screenSpaceStroke across a cell edge selects it`, () => {
      const { doodl, canvas } = make({ scale });
      doodl.setShapes([
        {
          id: "line",
          type: "freehand",
          points: [
            { x: 20, y: 96 },
            { x: 250, y: 96 },
          ],
          closed: false,
          style: { stroke: "#000", strokeWidth: 30, fill: "none", screenSpaceStroke: true }, // 15 px each side
        } as never,
      ]);
      click(canvas, 100 * scale, 96 * scale + 14); // 14 px below the centre: on the stroke
      expect(doodl.getSelectedIds()).toEqual(["line"]);
    });
  }

  test("a scale change re-indexes: the stroke width on screen follows the new scale", () => {
    const { doodl, canvas } = make({ scale: 1 });
    doodl.setShapes([
      {
        id: "line",
        type: "freehand",
        points: [
          { x: 20, y: 96 },
          { x: 250, y: 96 },
        ],
        closed: false,
        style: { stroke: "#000", strokeWidth: 30, fill: "none", screenSpaceStroke: true },
      } as never,
    ]);
    doodl.setScale(0.5); // 30 px is now 60 units: 30 each side
    click(canvas, 50, 62.5); // shape y 125: on the stroke, in row 1
    expect(doodl.getSelectedIds()).toEqual(["line"]);
  });
});

describe("a screenSpaceStroke freehand is hit along its visible width", () => {
  test("at scale 4, a 20 px stroke is hit 12 px out and not 30 px out", () => {
    const scale = 4;
    const { doodl, canvas } = make({ scale });
    // 20 CSS px wide: a stored strokeWidth of 20 would be 80 px on screen if it scaled
    doodl.setShapes([
      line(scale, { stroke: "#000", strokeWidth: 20, fill: "none", screenSpaceStroke: true }),
    ]);

    click(canvas, 250, 200 + 12); // 10 px of stroke and 6 px of tolerance reach 16
    expect(doodl.getSelectedIds()).toEqual(["line"]);

    doodl.select([]);
    click(canvas, 250, 200 + 30);
    expect(doodl.getSelectedIds()).toEqual([]);
  });

  test("at scale 0.25, the stroke is as wide on screen as at scale 4", () => {
    const scale = 0.25;
    const { doodl, canvas } = make({ scale });
    doodl.setShapes([
      line(scale, { stroke: "#000", strokeWidth: 20, fill: "none", screenSpaceStroke: true }),
    ]);

    click(canvas, 250, 200 + 12);
    expect(doodl.getSelectedIds()).toEqual(["line"]);

    doodl.select([]);
    click(canvas, 250, 200 + 18);
    expect(doodl.getSelectedIds()).toEqual([]);
  });

  test("hitTestShape with a view measures the drawn width; without one, the stored one", () => {
    const shape = {
      id: "f",
      type: "freehand",
      points: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      closed: false,
      style: { stroke: "#000", strokeWidth: 20, screenSpaceStroke: true },
    } as never;
    const p = { x: 50, y: 12 };
    // scale 1: the stored width is the drawn width: 10 + 0 reaches 10 only
    expect(hitTestShape(p, shape, 0, undefined, { scale: 1 }).hit).toBe(false);
    // scale 4: 20 px is 5 units, half 2.5
    expect(hitTestShape({ x: 50, y: 2 }, shape, 0, undefined, { scale: 4 }).hit).toBe(true);
    expect(hitTestShape({ x: 50, y: 3 }, shape, 0, undefined, { scale: 4 }).hit).toBe(false);
  });
});

describe("selection handles are a constant size on screen", () => {
  const bounds = { x: 100, y: 100, width: 200, height: 100 };

  for (const scale of SCALES) {
    test(`at scale ${scale}: the handle is ${HANDLE_SIZE} px, centred on the corner`, () => {
      const positions = getHandlePositions(bounds, scale);
      const tl = positions.get("top-left")!;
      // top-left corner of the handle's box, in units: half a handle up and left
      expect((bounds.x - tl.x) * scale).toBeCloseTo(HANDLE_SIZE / 2, 9);
      expect((bounds.y - tl.y) * scale).toBeCloseTo(HANDLE_SIZE / 2, 9);
    });

    test(`at scale ${scale}: the hit box is ${HANDLE_SIZE + 2 * HANDLE_HIT_TOLERANCE} px`, () => {
      const half = HANDLE_SIZE / 2 + HANDLE_HIT_TOLERANCE; // 9.5 px from the corner
      const corner = { x: bounds.x, y: bounds.y };
      const at = (dxPx: number, dyPx: number) =>
        hitTestHandle(
          { x: corner.x + dxPx / scale, y: corner.y + dyPx / scale },
          bounds,
          HANDLE_HIT_TOLERANCE,
          scale
        );
      expect(at(-(half - 0.5), 0)).toBe("top-left");
      expect(at(half - 0.5, -(half - 0.5))).toBe("top-left");
      expect(at(-(half + 0.5), 0)).toBeNull();
      expect(at(0, -(half + 0.5))).toBeNull();
    });
  }

  test("the sizes are 9 px drawn and a 19 px box", () => {
    expect(HANDLE_SIZE).toBe(9);
    expect(HANDLE_HIT_TOLERANCE).toBe(5);
  });

  for (const scale of SCALES) {
    test(`at scale ${scale}: the drawn handles are ${HANDLE_SIZE} px on screen`, () => {
      const { doodl, rec } = make({ scale });
      doodl.setShapes([
        {
          id: "r",
          type: "rect",
          x: 100 / scale,
          y: 100 / scale,
          width: 200 / scale,
          height: 100 / scale,
          style: { stroke: "#000", strokeWidth: 2, fill: "#f00" },
        } as never,
      ]);
      doodl.select(["r"]);
      rec.handleFills.length = 0;
      doodl.render();

      expect(rec.handleFills).toHaveLength(8);
      for (const [w, h] of rec.handleFills) {
        expect(w * scale).toBeCloseTo(HANDLE_SIZE, 6);
        expect(h * scale).toBeCloseTo(HANDLE_SIZE, 6);
      }
    });

    test(`at scale ${scale}: a click 8 px outside a corner grabs the handle, 12 px does not`, () => {
      const { doodl, canvas } = make({ scale });
      doodl.setShapes([
        {
          id: "r",
          type: "rect",
          x: 100 / scale,
          y: 100 / scale,
          width: 200 / scale,
          height: 100 / scale,
          style: { stroke: "#000", strokeWidth: 2, fill: "#f00" },
        } as never,
      ]);
      doodl.select(["r"]);

      click(canvas, 100 - 8, 100 - 8); // on the handle's hit box: still selected
      expect(doodl.getSelectedIds()).toEqual(["r"]);

      click(canvas, 100 - 12, 100 - 12); // empty canvas: selection cleared
      expect(doodl.getSelectedIds()).toEqual([]);
    });
  }
});

describe("vertex and edge hits in vertex edit mode are constant on screen", () => {
  for (const scale of SCALES) {
    test(`at scale ${scale}: a vertex is hit 7 px out and not 10; an edge 7 px out and not 10`, () => {
      const poly = {
        id: "p",
        type: "polygon",
        points: [
          { x: 100 / scale, y: 100 / scale },
          { x: 300 / scale, y: 100 / scale },
          { x: 300 / scale, y: 300 / scale },
        ],
        closed: true,
        style: { stroke: "#000", strokeWidth: 2, fill: "#f00" },
      } as never as DrawShape;
      const controller = new SelectController();
      const context = {
        shapes: [poly],
        selectedIds: ["p"],
        getShape: () => poly,
        findShapeAtPoint: () => null,
        scale,
      };
      const mods = { shift: false, ctrl: false, alt: false };
      // The controller keeps the context of its first start; edit mode is entered on it
      controller.onStart({ x: 0, y: 0 }, {} as never, mods, context as never);
      expect(controller.enterVertexEdit("p")).toBe(true);

      const hoverAt = (x: number, y: number) => {
        controller.onMove({ x: x / scale, y: y / scale }, mods);
        const state = controller.getVertexEditState();
        return { vertex: state?.hoveredVertexIndex ?? null, edge: state?.hoveredEdgeIndex ?? null };
      };

      // The vertex at screen (100, 100): 7 px out is on it, 10 px is not
      expect(hoverAt(100 - 7, 100).vertex).toBe(0);
      expect(hoverAt(100 - 10, 100).vertex).toBeNull();
      // The top edge runs along screen y = 100: 7 px above its middle is on it, 10 is not
      expect(hoverAt(200, 100 - 7)).toEqual({ vertex: null, edge: 0 });
      expect(hoverAt(200, 100 - 10)).toEqual({ vertex: null, edge: null });
    });
  }
});

describe("minStrokePx is a render-only floor", () => {
  const thin = {
    id: "t",
    type: "rect",
    x: 100,
    y: 100,
    width: 300,
    height: 200,
    style: { stroke: "#000", strokeWidth: 1, fill: "none" },
  };

  test("a stroke never draws thinner than minStrokePx on screen", () => {
    const { doodl, rec } = make({ scale: 0.1, minStrokePx: 1 });
    doodl.setShapes([thin as never]);
    rec.strokes.length = 0;
    doodl.render();

    expect(rec.strokes.length).toBeGreaterThan(0);
    // lineWidth is in shape units under a transform of dpr * scale
    for (const width of rec.strokes) {
      expect(width * 0.1).toBeGreaterThanOrEqual(1 - 1e-9);
    }
  });

  test("with the default (0) nothing changes", () => {
    const { doodl, rec } = make({ scale: 0.1 });
    doodl.setShapes([thin as never]);
    rec.strokes.length = 0;
    doodl.render();
    expect(rec.strokes).toEqual([1]);
  });

  test("setMinStrokePx changes the floor of a live instance: drawn at once, no new instance", () => {
    const { doodl, rec } = make({ scale: 0.1 });
    doodl.setShapes([thin as never]);
    rec.strokes.length = 0;
    doodl.render();
    expect(rec.strokes).toEqual([1]);

    doodl.setMinStrokePx(2);
    rec.strokes.length = 0;
    doodl.render();
    for (const width of rec.strokes) {
      expect(width * 0.1).toBeGreaterThanOrEqual(2 - 1e-9);
    }
    // the stored shape is not touched
    expect(doodl.getAllShapes()[0]!.style.strokeWidth).toBe(1);

    // 0, undefined and a value that is not a positive finite number: no floor
    for (const off of [0, undefined, Number.NaN, -1]) {
      doodl.setMinStrokePx(2);
      doodl.setMinStrokePx(off);
      rec.strokes.length = 0;
      doodl.render();
      expect(rec.strokes).toEqual([1]);
    }
  });

  test("setMinStrokePx keeps the shapes, the selection and the history", () => {
    const { doodl } = make({ scale: 0.1 });
    doodl.setShapes([thin as never]);
    doodl.addShape({ ...thin, id: "u", x: 10 } as never);
    expect(doodl.canUndo()).toBe(true);
    doodl.select(["t"]);
    doodl.setMinStrokePx(1);
    expect(doodl.getSelectedIds()).toEqual(["t"]);
    expect(doodl.canUndo()).toBe(true);
    expect(doodl.getShapes()).toHaveLength(2);
  });

  test("a stroke already wider than the floor is left alone", () => {
    const { doodl, rec } = make({ scale: 1, minStrokePx: 1 });
    doodl.setShapes([{ ...thin, style: { ...thin.style, strokeWidth: 3 } } as never]);
    rec.strokes.length = 0;
    doodl.render();
    expect(rec.strokes).toEqual([3]);
  });

  test("a screenSpaceStroke stroke keeps its own width", () => {
    const { doodl, rec } = make({ scale: 0.1, minStrokePx: 2 });
    doodl.setShapes([{ ...thin, style: { ...thin.style, screenSpaceStroke: true } } as never]);
    rec.strokes.length = 0;
    doodl.render();
    expect(rec.strokes).toEqual([1 / 0.1]);
  });

  test("stored data and the saved state are untouched", () => {
    const { doodl } = make({ scale: 0.1, minStrokePx: 1 });
    doodl.setShapes([thin as never]);
    doodl.render();
    expect(doodl.getAllShapes()[0]!.style.strokeWidth).toBe(1);
    expect(doodl.getState().shapes[0]!.style.strokeWidth).toBe(1);
    expect(JSON.parse(doodl.exportJSON()).shapes[0].style.strokeWidth).toBe(1);
  });

  test("hit tests use the floored width", () => {
    const shape = {
      id: "t",
      type: "freehand",
      points: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      closed: false,
      style: { stroke: "#000", strokeWidth: 1 },
    } as never;
    // scale 0.1, floor 1 px: the stroke draws 10 units wide, half 5
    const view = { scale: 0.1, minStrokePx: 1 };
    expect(hitTestShape({ x: 50, y: 4 }, shape, 0, undefined, view).hit).toBe(true);
    expect(hitTestShape({ x: 50, y: 6 }, shape, 0, undefined, view).hit).toBe(false);
    // without the floor the stored half width, 0.5
    expect(hitTestShape({ x: 50, y: 4 }, shape, 0, undefined, { scale: 0.1 }).hit).toBe(false);
  });

  test("an end-to-end click at scale 0.1 reaches a floored stroke", () => {
    const scale = 0.1;
    const { doodl, canvas } = make({ scale, minStrokePx: 1 });
    doodl.setShapes([line(scale, { stroke: "#000", strokeWidth: 1, fill: "none" })]);
    click(canvas, 250, 200 + 5);
    expect(doodl.getSelectedIds()).toEqual(["line"]);
  });

  test("a negative or non-finite minStrokePx is no floor", () => {
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const { doodl, rec } = make({ scale: 0.1, minStrokePx: bad });
      doodl.setShapes([thin as never]);
      rec.strokes.length = 0;
      doodl.render();
      expect(rec.strokes).toEqual([1]);
    }
  });
});

describe("SpatialIndex.queryPoint with a radius", () => {
  const items = [
    { id: "a", x: 0, y: 0, width: 50, height: 50 },
    { id: "b", x: 250, y: 0, width: 50, height: 50 },
    // enough far-off cells that the query's few cells are fewer than the index's
    ...Array.from({ length: 30 }, (_, i) => ({ id: `far${i}`, x: 5000 + i * 200, y: 5000, width: 10, height: 10 })),
  ];
  const index = new SpatialIndex<(typeof items)[number]>((i) => i, { cellSize: 100 });
  index.rebuild(items);

  test("without a radius only the point's own cell", () => {
    expect(index.queryPoint({ x: 120, y: 10 }).map((i) => i.id)).toEqual([]);
  });

  test("a radius reaches the neighbouring cells", () => {
    expect(index.queryPoint({ x: 120, y: 10 }, 30).map((i) => i.id)).toEqual(["a"]);
    expect(index.queryPoint({ x: 120, y: 10 }, 200).map((i) => i.id).sort()).toEqual(["a", "b"]);
  });

  test("a radius larger than the index reaches every item", () => {
    expect(index.queryPoint({ x: 120, y: 10 }, 1e6)).toHaveLength(items.length);
  });
});

