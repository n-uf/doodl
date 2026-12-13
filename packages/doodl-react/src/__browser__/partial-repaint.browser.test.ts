/**
 * `createDoodl` paints only what changed since the last frame. Does the canvas then show what it
 * shows when every frame is painted whole? (Real Chromium: only a real canvas has real pixels.)
 *
 * Two instances get the same random steps, one painting regions and one everything
 * (`useDirtyRects: false`), and their pixels are compared after every step. The frames are run by
 * hand with a clock of our own, so that both paint the same moment of an animation.
 *
 * `VITE_DOODL_SEEDS=20` (and `VITE_DOODL_FIRST_SEED=100`) for a longer run, with a larger
 * `--testTimeout`. A red one names its seed and last steps.
 */

import {
  type ActivationAnimationType,
  createDoodl,
  type Doodl,
  type DrawShape,
  type DrawTool,
  markerSettings,
  registerBuiltinShapes,
  resetMarkerSettings,
  setMarkerSettings,
  type ShapeStyle,
} from "@n-uf/doodl";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createAnnotationDocument, createPageView } from "./multipage/core-internal";

declare global {
  /** Vite's: the `VITE_` variables the run was started with */
  interface ImportMeta {
    readonly env: Record<string, string | undefined>;
  }
}

registerBuiltinShapes();

const W = 600;
const H = 440;
/** The share of the pixels in which clipped edges may differ from unclipped ones, see `Trio` */
const SMOOTHED = 0.005;
const STEPS = 24;
const SEEDS = Number(import.meta.env.VITE_DOODL_SEEDS ?? 1);
const FIRST = Number(import.meta.env.VITE_DOODL_FIRST_SEED ?? 1);

// =============================================================================
// Frames and clock
// =============================================================================

let clock = 1000;
let due: FrameRequestCallback[] = [];
const real = {
  raf: window.requestAnimationFrame,
  cancel: window.cancelAnimationFrame,
  now: performance.now,
  ratio: window.devicePixelRatio,
};

beforeAll(() => {
  window.requestAnimationFrame = (run) => due.push(run);
  window.cancelAnimationFrame = () => undefined;
  performance.now = () => clock;
});

afterAll(() => {
  window.requestAnimationFrame = real.raf;
  window.cancelAnimationFrame = real.cancel;
  performance.now = real.now;
  setRatio(real.ratio);
});

function setRatio(value: number): void {
  Object.defineProperty(window, "devicePixelRatio", { value, configurable: true });
}

/** One frame, for every canvas that asked for one */
function frame(): void {
  clock += 40;
  const run = due;
  due = [];
  for (const callback of run) callback(clock);
}

// =============================================================================
// Random steps
// =============================================================================

type Random = () => number;

function randomOf(seed: number): Random {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(r: Random, list: readonly T[]): T => list[Math.floor(r() * list.length)]!;
const between = (r: Random, low: number, high: number): number => low + r() * (high - low);
const maybe = <T>(r: Random, chance: number, value: T): T | undefined => (r() < chance ? value : undefined);

const COLOURS = ["#c00", "#0a0", "#00c", "#f90", "#a0f", "#099"];

function randomStyle(r: Random): ShapeStyle {
  const style: ShapeStyle = {
    stroke: pick(r, [...COLOURS, "none"]),
    strokeWidth: pick(r, [1, 2, 2, 3, 3, 8, 20]),
    strokeOpacity: pick(r, [1, 0.4]),
    fill: pick(r, [...COLOURS, "none"]),
    fillOpacity: pick(r, [1, 0.3]),
    strokeAlign: maybe(r, 0.3, pick(r, ["inside", "outside"] as const)),
    screenSpaceStroke: maybe(r, 0.2, true),
    strokeDash: maybe(r, 0.2, [7, 4]),
    strokeLineCap: maybe(r, 0.2, pick(r, ["butt", "round", "square"] as const)),
    strokeLineJoin: maybe(r, 0.3, pick(r, ["miter", "round", "bevel"] as const)),
    miterLimit: maybe(r, 0.1, 20),
    cornerRadius: maybe(r, 0.2, 9),
    blendMode: maybe(r, 0.2, "multiply"),
    shadow: maybe(r, 0.2, {
      color: "rgba(0,0,0,0.6)",
      blur: between(r, 0, 20),
      offsetX: between(r, -15, 15),
      offsetY: between(r, -15, 15),
    }),
    outline: maybe(r, 0.2, {
      stroke: pick(r, COLOURS),
      strokeWidth: between(r, 1, 6),
      offset: between(r, 0, 8),
      style: pick(r, ["ring", "corner-bracket"] as const),
      glow: maybe(r, 0.5, { color: "rgba(0,90,255,0.8)", blur: between(r, 2, 24) }),
    }),
  };
  for (const key of Object.keys(style) as (keyof ShapeStyle)[]) {
    if (style[key] === undefined) delete style[key];
  }
  return style;
}

let made = 0;

function randomShape(r: Random): DrawShape {
  const x = between(r, -20, W);
  const y = between(r, -20, H);
  const width = between(r, 2, 90);
  const height = between(r, 2, 70);
  const points = (count: number) =>
    Array.from({ length: count }, () => ({ x: x + r() * width, y: y + r() * height }));
  const base = { id: `s${made++}`, style: randomStyle(r) };
  const turned = r() < 0.25 ? { rotation: between(r, -180, 180) } : {};
  const behavior =
    r() < 0.25
      ? {
          behavior: {
            persisted: true,
            selectable: true,
            editable: r() < 0.7,
            tracked: true,
            deletable: true,
            zOrder: pick(r, [10, 100, 200]),
            styleMode: pick(r, ["normal", "muted", "ghost", "glass"]),
          },
        }
      : {};
  const own = pick<() => object>(r, [
    () => ({ type: "rect", x, y, width, height, ...turned }),
    () => ({ type: "ellipse", cx: x, cy: y, rx: width / 2, ry: height / 2, ...turned }),
    () => ({ type: "polygon", points: points(3 + Math.floor(r() * 4)) }),
    () => ({
      type: "freehand",
      closed: r() < 0.3,
      points: points(2 + Math.floor(r() * 8)),
      ...(r() < 0.5 ? { pathMode: "linear" } : {}),
    }),
    () => ({
      type: "text",
      x,
      y,
      text: pick(r, ["fjord", "Ågy Qj", "W", "two words", "漢字 ok"]),
      fontSize: pick(r, [9, 16, 40]),
      fontFamily: pick(r, ["serif", "sans-serif", "cursive"]),
      ...(r() < 0.5 ? { fontStyle: "italic", fontWeight: "bold" } : {}),
      ...(r() < 0.5 ? { textAlign: pick(r, ["left", "center", "right"]) } : {}),
      ...(r() < 0.5 ? { textBaseline: pick(r, ["top", "middle", "bottom"]) } : {}),
      ...(r() < 0.2 ? { maxWidth: 30 } : {}),
      ...turned,
    }),
    () => ({
      type: "text-highlight",
      text: "marked",
      rects: [
        { x, y, width: width + 5, height: 14 },
        { x: x + 10, y: y + 18, width, height: 12 },
      ],
      style: { fill: pick(r, COLOURS), fillOpacity: 0.4, blendMode: "multiply" },
    }),
  ])();
  return { ...base, ...behavior, ...own } as unknown as DrawShape;
}

const DRAW_TOOLS: DrawTool[] = ["rect", "ellipse", "freehand", "highlight", "polygon"];

/** A mouse event at canvas CSS pixel (x, y): all canvases lie at the page's corner */
function mouse(target: EventTarget, type: string, x: number, y: number): void {
  const buttons = type === "mousedown" || (type === "mousemove" && target === window) ? 1 : 0;
  target.dispatchEvent(
    new MouseEvent(type, { clientX: x, clientY: y, buttons, bubbles: true, cancelable: true })
  );
}

function makeCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  canvas.style.cssText = "position:fixed;left:0;top:0";
  // The first call decides for all: every canvas is drawn by the CPU, so that the same drawing gives the same bits
  canvas.getContext("2d", { willReadFrequently: true });
  document.body.appendChild(canvas);
  return canvas;
}

// =============================================================================
// The comparison
// =============================================================================

type Rect = [x: number, y: number, width: number, height: number];

const inside = (rects: Rect[], x: number, y: number): boolean =>
  rects.some(([rx, ry, w, h]) => x >= rx && y >= ry && x < rx + w && y < ry + h);

/**
 * The pixels that differ, or null. A channel counts as it shows (times its alpha: the colour of a
 * nearly transparent pixel is rounded coarsely); up to `allowed` is no difference.
 */
function difference(a: ImageData, b: ImageData, allowed: number, except: Rect[] = []): string | null {
  expect([a.width, a.height]).toEqual([b.width, b.height]);
  const left = new Uint32Array(a.data.buffer);
  const right = new Uint32Array(b.data.buffer);
  let count = 0;
  let most = 0;
  let [x0, y0, x1, y1] = [a.width, a.height, 0, 0];
  for (let i = 0; i < left.length; i++) {
    if (left[i] === right[i]) continue;
    const x = i % a.width;
    const y = Math.floor(i / a.width);
    if (inside(except, x, y)) continue;
    const at = i * 4;
    const alphas = [a.data[at + 3]!, b.data[at + 3]!] as const;
    let by = Math.abs(alphas[0] - alphas[1]);
    for (let k = at; k < at + 3; k++) {
      by = Math.max(by, Math.abs(a.data[k]! * alphas[0] - b.data[k]! * alphas[1]) / 255);
    }
    if (by <= allowed) continue;
    count++;
    most = Math.max(most, by);
    [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  }
  return count === 0 ? null : `${count} pixels differ by up to ${most}, within ${x0},${y0} to ${x1},${y1}`;
}

/**
 * Three canvases of the same picture:
 * - `regions` paints what changed;
 * - `everything` paints all there is, and gets the clip of the first one's regions from here;
 * - `whole` paints all of the canvas.
 *
 * The first two must be the same to the last bit: a difference is a shape that was left out of a
 * region. And outside the regions nothing may have changed on `whole`: a difference there is a
 * region that is too small. Together: the first shows what the last one does. Comparing those two
 * directly is not exact: without a GPU (as here) Chromium smooths the edges of a line or a curve a
 * little differently when there is a clip, with or without doodl; on a GPU it does not. It is done
 * too, with room for that.
 */
class Trio {
  readonly canvases = [makeCanvas(), makeCanvas(), makeCanvas()] as const;
  /** Frames the first canvas painted whole, in part, and not at all */
  readonly frames = { whole: 0, part: 0, none: 0 };
  /** What the first canvas painted in this frame */
  private painted: "all" | Rect[] = [];
  private before: ImageData | null = null;

  constructor() {
    const { rect, clearRect, beginPath } = CanvasRenderingContext2D.prototype;
    const clip = CanvasRenderingContext2D.prototype.clip as (this: CanvasRenderingContext2D) => void;
    const [regions, everything] = this.canvases.map((canvas) => canvas.getContext("2d")!);
    // The render driver clips to its regions, then clears, then paints; no shape clips
    let path: Rect[] = [];
    let clipped: Rect[] | null = null;
    regions!.beginPath = () => {
      path = [];
      beginPath.call(regions);
    };
    regions!.rect = (...args) => {
      path.push(args);
      rect.apply(regions!, args);
    };
    regions!.clip = () => {
      clipped = path;
      clip.call(regions!);
    };
    regions!.clearRect = (...args) => {
      this.painted = clipped ?? "all";
      clipped = null;
      clearRect.apply(regions!, args);
    };
    everything!.clearRect = (...args) => {
      if (this.painted !== "all") {
        beginPath.call(everything);
        for (const area of this.painted) rect.apply(everything!, area);
        clip.call(everything!);
      }
      clearRect.apply(everything!, args);
    };
  }

  /** Runs the frame (`run`, for every canvas there is) and says what is wrong with it, if something is. */
  check(): string | null {
    const [regions, everything, whole] = this.canvases.map((canvas) =>
      canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height)
    ) as [ImageData, ImageData, ImageData];
    const { painted, before } = this;
    this.painted = [];
    this.before = whole;
    this.frames[painted === "all" ? "whole" : painted.length > 0 ? "part" : "none"]++;
    // Else the pixels on the region's edge keep some of what they showed
    if (painted !== "all" && !painted.flat().every(Number.isInteger)) {
      return `a region ends within a pixel: ${JSON.stringify(painted)}`;
    }
    const left = difference(regions, everything, 0);
    if (left) return `a shape is missing from a region ${JSON.stringify(painted)}: ${left}`;
    const small =
      painted !== "all" && before && before.width === whole.width && difference(before, whole, 0, painted);
    if (small) return `changed outside the regions ${JSON.stringify(painted)}: ${small}`;
    const other = difference(regions, whole, 32);
    return other && parseInt(other) > SMOOTHED * whole.width * whole.height
      ? `not what a whole canvas shows: ${other}`
      : null;
  }

  remove(): void {
    for (const canvas of this.canvases) canvas.remove();
  }
}

// =============================================================================
// createDoodl
// =============================================================================

/** One seed's walk; gives back how many frames were painted whole, in part, and not at all. */
function walk(seed: number, ratio: number, scale: number): Trio["frames"] {
  const r = randomOf(seed);
  setRatio(ratio);
  due = [];
  const trio = new Trio();
  const { canvases } = trio;
  const both: Doodl[] = canvases.map((canvas, i) =>
    createDoodl(canvas, {
      scale,
      backgroundColor: pick(randomOf(seed), ["transparent", "#fffbe6", "rgba(255,200,0,0.3)"]),
      performanceConfig: { useDirtyRects: i === 0 },
    })
  );
  const log: string[] = [];
  const each = (name: string, act: (doodl: Doodl) => void): void => {
    log.push(name);
    for (const doodl of both) act(doodl);
  };
  /** Frame by frame, so that each of a drag's is compared */
  const compare = (): void => {
    frame();
    const wrong = trio.check();
    if (wrong) {
      throw new Error(`seed ${seed}, ratio ${ratio}, scale ${scale}: ${wrong}\n${log.slice(-8).join("\n")}`);
    }
  };
  const at = (): [number, number] => [between(r, 0, W), between(r, 0, H)];
  const down = (x: number, y: number): void => {
    log.push(`down ${x},${y}`);
    for (const canvas of canvases) mouse(canvas, "mousedown", x, y);
    compare();
  };
  const drag = (x: number, y: number, x2: number, y2: number): void => {
    down(x, y);
    const moves = 1 + Math.floor(r() * 4);
    for (let i = 1; i <= moves; i++) {
      log.push(`drag ${i}/${moves} to ${x2},${y2}`);
      mouse(window, "mousemove", x + ((x2 - x) * i) / moves, y + ((y2 - y) * i) / moves);
      compare();
    }
    mouse(window, "mouseup", x2, y2);
  };
  const idsOf = (): string[] => both[0]!.getAllShapes().map((s) => s.id);
  /** A drawn mark has an id of its own in each instance: shapes are named by their place */
  const select = (places: number[]): void =>
    each(`select ${places}`, (d) => {
      const ids = d.getAllShapes().map((s) => s.id);
      d.select(places.map((i) => ids[i]!).filter(Boolean));
    });
  const place = (): number => Math.floor(r() * Math.max(1, idsOf().length));
  const near = between(r, -12, 12);

  const steps: Array<[number, () => void]> = [
    [4, () => {
      const shape = randomShape(r);
      each(`add ${JSON.stringify(shape)}`, (d) => d.addShape(shape));
    }],
    [4, () => {
      const i = place();
      const style = randomStyle(r);
      const next = randomShape(r);
      each(`update ${i} ${JSON.stringify(style)}`, (d) => {
        const shape = d.getAllShapes()[i];
        if (!shape) return;
        const geometry = next.type === shape.type ? { ...next, id: undefined, behavior: undefined } : {};
        const updates = { ...geometry, style } as Partial<DrawShape> & Record<string, unknown>;
        delete updates.id;
        delete updates.behavior;
        d.updateShape(shape.id, updates);
      });
    }],
    [2, () => select([place()])],
    [2, () => select([place(), place(), place()])],
    [1, () => select([])],
    [1, () => each("select all", (d) => d.selectAll())],
    [1, () => each("delete", (d) => d.deleteSelected())],
    [2, () => each("undo", (d) => d.undo())],
    [1, () => each("redo", (d) => d.redo())],
    // Move what is selected, or press somewhere
    [4, () => {
      each("tool select", (d) => d.setTool("select"));
      drag(...at(), ...at());
    }],
    // A shape's corner: its handle, when it shows one
    [4, () => {
      each("tool select", (d) => d.setTool("select"));
      select([place()]);
      const shape = both[0]!.getAllShapes()[place()] as unknown as { x?: number; y?: number; cx?: number; cy?: number };
      const x = (shape?.x ?? shape?.cx ?? 50) * scale + near;
      const y = (shape?.y ?? shape?.cy ?? 50) * scale + near;
      drag(x, y, x + between(r, -60, 60), y + between(r, -60, 60));
    }],
    [5, () => {
      const tool = pick(r, DRAW_TOOLS);
      const style = randomStyle(r);
      each(`tool ${tool} ${JSON.stringify(style)}`, (d) => {
        d.setTool(tool);
        d.setStyle(style);
      });
      compare();
      if (tool !== "polygon") return drag(...at(), ...at());
      for (let i = 0; i < 4; i++) {
        const [x, y] = at();
        for (const canvas of canvases) mouse(canvas, "mousemove", x, y);
        compare();
        down(x, y);
        mouse(window, "mouseup", x, y);
        compare();
      }
      if (r() < 0.4) return; // left open: the next step finds it so
      const [x, y] = at();
      for (const canvas of canvases) mouse(canvas, "dblclick", x, y);
    }],
    // A polygon's vertices
    [3, () => {
      const points = [0, 1, 2, 3].map(() => ({ x: between(r, 30, 300), y: between(r, 30, 250) }));
      const shape = { id: `v${made++}`, type: "polygon", points, style: { ...randomStyle(r), fill: "#0a0" } };
      each(`polygon ${JSON.stringify(shape)}`, (d) => {
        d.setTool("select");
        d.addShape(shape as unknown as DrawShape);
        d.select([shape.id]);
      });
      compare();
      const x = ((points[0]!.x + points[1]!.x + points[2]!.x) / 3) * scale;
      const y = ((points[0]!.y + points[1]!.y + points[2]!.y) / 3) * scale;
      for (const canvas of canvases) mouse(canvas, "dblclick", x, y);
      compare();
      for (const p of points) {
        for (const canvas of canvases) mouse(canvas, "mousemove", p.x * scale, p.y * scale);
        compare();
      }
      drag(points[0]!.x * scale, points[0]!.y * scale, ...at());
    }],
    [2, () => {
      const [x, y] = at();
      log.push(`hover ${x},${y}`);
      for (const canvas of canvases) mouse(canvas, "mousemove", x, y);
    }],
    [1, () => {
      const order = r();
      each("another order", (d) => {
        const list = d.getAllShapes();
        const cut = Math.floor(order * list.length);
        d.setShapes([...list.slice(cut), ...list.slice(0, cut)]);
      });
    }],
    [1, () => {
      const i = place();
      const type = pick<ActivationAnimationType>(r, ["ping", "locateFlash"]);
      each(`${type} ${i}`, (d) => {
        const shape = d.getAllShapes()[i];
        if (shape) d.ping(shape.id, { type, duration: 200 });
      });
      for (let i = 0; i < 7; i++) compare();
    }],
    [1, () => {
      const readOnly = r() < 0.5;
      each(`readOnly ${readOnly}`, (d) => d.setReadOnly(readOnly));
    }],
    [1, () => {
      const px = pick(r, [0, 3]);
      each(`minStrokePx ${px}`, (d) => d.setMinStrokePx(px));
    }],
    [1, () => {
      const colour = pick(r, ["transparent", "#eef", "rgba(0,90,0,0.2)"]);
      each(`background ${colour}`, (d) => d.setBackgroundColor(colour));
    }],
  ];
  const total = steps.reduce((sum, [weight]) => sum + weight, 0);

  try {
    for (let i = 0; i < 14; i++) {
      const shape = randomShape(r);
      each(`add ${JSON.stringify(shape)}`, (d) => d.addShape(shape));
    }
    compare();
    for (let i = 0; i < STEPS; i++) {
      let at = r() * total;
      const step = steps.find(([weight]) => (at -= weight) < 0)!;
      step[1]();
      compare();
      // Nothing more was asked for: an idle canvas is not painted
      compare();
    }
    // The walk did the same to both
    const [a, b] = both.map((d) => d.getAllShapes().map((s) => ({ ...s, id: "" })));
    expect(a).toEqual(b);
  } finally {
    for (const doodl of both) doodl.destroy();
    trio.remove();
  }
  return trio.frames;
}

describe("painting the changed region shows what painting everything shows", () => {
  for (const ratio of [1, 1.25, 2]) {
    for (const scale of [1, 0.6, 1.37]) {
      it(`ratio ${ratio}, scale ${scale}`, () => {
        const frames = { whole: 0, part: 0, none: 0 };
        for (let seed = FIRST; seed < FIRST + SEEDS; seed++) {
          const of = walk(seed * 1000 + ratio * 100 + scale * 10, ratio, scale);
          for (const kind of ["whole", "part", "none"] as const) frames[kind] += of[kind];
        }
        // Else whole canvases were compared with whole canvases
        expect(frames.part).toBeGreaterThan(10);
        expect(frames.none).toBeGreaterThan(10);
      }, 60_000);
    }
  }
});

describe("a shape that paints far past its bounds leaves nothing behind when it moves or goes", () => {
  const red = { stroke: "#c00", strokeWidth: 2, fill: "#fc0", fillOpacity: 1 };
  const box = { type: "rect", x: 200, y: 150, width: 120, height: 10 };
  const text = { type: "text", x: 260, y: 200, text: "fjord Qy", fontSize: 60, fontFamily: "serif" };
  const cases: Record<string, object> = {
    "a turned rect": { ...box, rotation: 90, style: red },
    "a turned ellipse": { type: "ellipse", cx: 260, cy: 180, rx: 80, ry: 4, rotation: 70, style: red },
    "a turned text": { ...text, rotation: 120, style: red },
    "an italic text, outlined": { ...text, fontStyle: "italic", style: { ...red, strokeWidth: 12 } },
    "a text with accents on accents": {
      ...text,
      text: "ế̂́̂",
      fontSize: 90,
      style: { fill: "#c00", stroke: "none", strokeWidth: 0 },
    },
    "a thick outside stroke": { ...box, width: 40, style: { ...red, strokeWidth: 90, strokeAlign: "outside" } },
    "a stroke of a constant width on screen": { ...box, style: { ...red, strokeWidth: 50, screenSpaceStroke: true } },
    "a spike": {
      type: "polygon",
      points: [{ x: 220, y: 150 }, { x: 270, y: 152 }, { x: 220, y: 154 }],
      style: { ...red, strokeWidth: 5, miterLimit: 60 },
    },
    "a spike of the pen": {
      type: "freehand",
      closed: false,
      pathMode: "linear",
      points: [{ x: 220, y: 150 }, { x: 270, y: 155 }, { x: 220, y: 160 }],
      style: { ...red, strokeWidth: 8 },
    },
    "a shadow": { ...box, style: { ...red, shadow: { color: "#000", blur: 50, offsetX: 30, offsetY: -40 } } },
    "a glowing outline": {
      ...box,
      style: { ...red, outline: { stroke: "#00c", strokeWidth: 10, offset: 20, glow: { color: "#00f", blur: 50 } } },
    },
    "a size below zero": { ...box, x: 340, y: 200, width: -120, height: -60, style: red },
    "a marker": {
      type: "text-highlight",
      text: "marked",
      rects: [{ x: 200, y: 150, width: 90, height: 40 }],
      style: { fill: "#fc0", fillOpacity: 1 },
    },
  };
  afterEach(() => resetMarkerSettings());

  for (const [name, shape] of Object.entries(cases)) {
    it(name, () => {
      if (name === "a marker") setMarkerSettings({ glowExpand: 40, waveAmplitude: 5, endTaper: 1 });
      for (const ratio of [0.5, 1, 1.25, 2]) {
        for (const scale of [0.5, 1]) {
          setRatio(ratio);
          due = [];
          const trio = new Trio();
          const all = trio.canvases.map((canvas, i) =>
            createDoodl(canvas, { scale, performanceConfig: { useDirtyRects: i === 0 } })
          );
          const step = (what: string, act: (doodl: Doodl) => void): void => {
            for (const doodl of all) act(doodl);
            frame();
            expect(trio.check(), `${what}, ratio ${ratio}, scale ${scale}`).toBeNull();
          };
          const add = (id: string) => (doodl: Doodl) =>
            doodl.addShape({ id, behavior: { zOrder: 50 }, ...shape } as unknown as DrawShape);
          try {
            step("added", add("a"));
            // Beside it, so that its edge runs through what is repainted next
            step("a neighbour", (d) =>
              d.addShape({ ...box, id: "b", x: 200, y: 290, style: red } as unknown as DrawShape)
            );
            step("the neighbour moved", (d) => d.updateShape("b", { y: 270 } as Partial<DrawShape>));
            step("gone", (d) => d.removeShape("a"));
            expect(trio.frames.part).toBeGreaterThan(0);
          } finally {
            for (const doodl of all) doodl.destroy();
            trio.remove();
          }
        }
      }
    });
  }

  it("a marker whose settings changed since it was painted", () => {
    setRatio(1);
    const mark = { ...cases["a marker"], id: "a" } as unknown as DrawShape;
    const other = { ...box, id: "b", x: 450, y: 400, style: red } as unknown as DrawShape;
    const moved = { rects: [{ x: 200, y: 350, width: 90, height: 40 }] } as Partial<DrawShape>;
    // The settings are the page's: each way of changing them, none of which asks for a frame
    for (const change of [resetMarkerSettings, () => void (markerSettings.glowExpand = 5)]) {
      // What the next frame changes: the mark itself, or another shape far from it
      for (const then of [["a", moved], ["b", { x: 460 } as Partial<DrawShape>]] as const) {
        setMarkerSettings({ glowExpand: 60, glowOpacity: 0.9 });
        due = [];
        const trios = [new Trio(), new Trio()];
        const all = trios.flatMap((trio) =>
          trio.canvases.map((canvas, i) => createDoodl(canvas, { performanceConfig: { useDirtyRects: i === 0 } }))
        );
        const step = (what: string, act: (doodl: Doodl) => void): void => {
          for (const doodl of all) act(doodl);
          frame();
          for (const trio of trios) expect(trio.check(), what).toBeNull();
        };
        try {
          step("added", (d) => d.setShapes([mark, other]));
          change();
          step(`then ${then[0]}`, (d) => d.updateShape(then[0], then[1]));
          const whole = trios.map((trio) => trio.frames.whole);
          step("and back to regions", (d) => d.updateShape("b", { x: 470 } as Partial<DrawShape>));
          expect(trios.map((trio) => trio.frames.whole)).toEqual(whole);
        } finally {
          for (const doodl of all) doodl.destroy();
          for (const trio of trios) trio.remove();
        }
      }
    }
  });

  it("the handles at a small scale, and a polygon's dots at a large one", () => {
    setRatio(1);
    const thin: ShapeStyle = { stroke: "#c00", strokeWidth: 1, fill: "#fc0", strokeLineJoin: "round" };
    for (const scale of [0.15, 6]) {
      due = [];
      const trio = new Trio();
      const all = trio.canvases.map((canvas, i) =>
        createDoodl(canvas, { scale, initialStyle: thin, performanceConfig: { useDirtyRects: i === 0 } })
      );
      const step = (act: (doodl: Doodl) => void = () => undefined): void => {
        for (const doodl of all) act(doodl);
        frame();
        expect(trio.check(), `scale ${scale}`).toBeNull();
      };
      const at = (type: string, x: number, y: number): void => {
        for (const canvas of trio.canvases) mouse(canvas, type, x, y);
      };
      try {
        const size = 60 / scale;
        step((d) =>
          d.addShape({ id: "a", type: "rect", x: size, y: size, width: size, height: size, style: thin } as DrawShape)
        );
        step((d) => d.select(["a"]));
        step((d) => d.select([]));
        step((d) => d.setTool("polygon"));
        for (const [x, y] of [[300, 200], [360, 200], [330, 240]] as const) {
          at("mousemove", x, y);
          step();
          at("mousedown", x, y);
          mouse(window, "mouseup", x, y);
          step();
        }
        // Back at the first point, its ring shows
        at("mousemove", 302, 202);
        step();
        step((d) => d.setTool("select"));
        expect(trio.frames.part).toBeGreaterThan(3);
      } finally {
        for (const doodl of all) doodl.destroy();
        trio.remove();
      }
    }
  });
});

// =============================================================================
// Several views of one document
// =============================================================================

describe("two pages of one document", () => {
  it("each view shows what it shows painted whole", () => {
    setRatio(1.25);
    for (let seed = FIRST; seed < FIRST + SEEDS; seed++) {
      const r = randomOf(seed);
      due = [];
      const trios = [new Trio(), new Trio()];
      const sides = [0, 1, 2].map((side) => {
        const doc = createAnnotationDocument();
        const canvases = trios.map((trio) => trio.canvases[side]!);
        const views = canvases.map((canvas, i) =>
          createPageView(doc, `p${i}`, canvas, { performanceConfig: { useDirtyRects: side === 0 } })
        );
        return { doc, canvases, views };
      });
      const compare = (what: string): void => {
        frame();
        trios.forEach((trio, page) => {
          const wrong = trio.check();
          if (wrong) throw new Error(`seed ${seed}, page ${page}, ${what}: ${wrong}`);
        });
      };
      try {
        for (const { doc } of sides) {
          for (const page of [0, 1]) {
            const some = randomOf(seed + page);
            for (let i = 0; i < 5; i++) {
              const shape = { ...randomShape(some), id: `p${page}-${i}` } as DrawShape;
              doc.transact("Load", (tx) => tx.add(`p${page}`, shape), { history: false });
            }
          }
        }
        for (let i = 0; i < 40; i++) {
          const page = r() < 0.5 ? 0 : 1;
          const shape = randomShape(r);
          const at = [between(r, 0, W), between(r, 0, H), between(r, 0, W), between(r, 0, H)] as const;
          const act = pick(r, ["add", "add", "select", "drag", "draw", "undo"] as const);
          const share = r();
          // (a drawn mark has an id of its own in each document: it stays out)
          const chosen = [0, 1]
            .flatMap((p) => sides[0]!.doc.getPageShapes(`p${p}`).map((s) => s.id))
            .filter((id, k) => /^[ps]\d/.test(id) && (k * 0.37 + share) % 1 < 0.3);
          for (const { doc, canvases } of sides) {
            if (act === "add") doc.transact("Add", (tx) => tx.add(`p${page}`, shape));
            if (act === "select") doc.select(chosen);
            if (act === "undo") doc.undo();
            if (act === "drag" || act === "draw") {
              doc.setTool(act === "drag" ? "select" : "ellipse");
              mouse(canvases[page]!, "mousedown", at[0], at[1]);
            }
          }
          compare(`${i} ${act}`);
          if (act === "drag" || act === "draw") {
            mouse(window, "mousemove", at[2], at[3]);
            compare(`${i} ${act} moved`);
            mouse(window, "mouseup", at[2], at[3]);
            compare(`${i} ${act} ended`);
          }
        }
        trios.forEach((trio, page) => {
          for (const { doc } of sides) expect(doc.getPageShapes(`p${page}`).length).toBeGreaterThan(3);
          expect(trio.frames.part).toBeGreaterThan(5);
          expect(trio.frames.none).toBeGreaterThan(5);
        });
      } finally {
        for (const { views } of sides) for (const view of views) view.destroy();
        for (const trio of trios) trio.remove();
      }
    }
  }, 60_000);
});
