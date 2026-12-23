// @vitest-environment jsdom
/**
 * A freehand stroke's hit test against the path `renderFreehand` really strokes
 * (its recorded canvas calls), over generated strokes and through the engine.
 */

import { afterEach, describe, expect, test, vi } from "vitest";
import { hitTestShape } from "../shapes/common/dispatch";
import { renderFreehand } from "../shapes/freehand/render";
import type { FreehandShape } from "../shapes/freehand/types";
import { click, mountDoodl } from "./doodl-harness";

/** How far the hit test's straight pieces may be from the drawn curve (shape units) */
const FLATNESS = 0.25;
/** The same for the oracle's own, much finer pieces */
const ORACLE_FLATNESS = FLATNESS / 64;

type XY = readonly [number, number];
type Segment = readonly [XY, XY];

function freehand(over: Partial<FreehandShape>): FreehandShape {
  return {
    id: "f",
    type: "freehand",
    points: [],
    closed: false,
    style: { stroke: "#000", strokeWidth: 1, fill: "none" },
    ...over,
  } as FreehandShape;
}

/** What `renderFreehand` strokes, from its canvas calls, as fine straight segments */
function drawnSegments(shape: FreehandShape): Segment[] {
  const out: Segment[] = [];
  let first: XY = [0, 0];
  let at: XY = [0, 0];
  const to = (next: XY): void => {
    out.push([at, next]);
    at = next;
  };
  const calls: Record<string, (...args: number[]) => void> = {
    moveTo: (x, y) => {
      first = at = [x!, y!];
    },
    lineTo: (x, y) => to([x!, y!]),
    quadraticCurveTo: (cx, cy, x, y) => {
      const [ax, ay] = at;
      const bend = Math.hypot(ax - 2 * cx! + x!, ay - 2 * cy! + y!);
      const steps = Math.max(1, Math.ceil(Math.sqrt(bend / (4 * ORACLE_FLATNESS))));
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        const u = 1 - t;
        to([u * u * ax + 2 * u * t * cx! + t * t * x!, u * u * ay + 2 * u * t * cy! + t * t * y!]);
      }
    },
    closePath: () => to(first),
  };
  const ctx = new Proxy(
    {},
    { get: (_t, prop: string) => calls[prop] ?? (() => undefined), set: () => true }
  ) as unknown as CanvasRenderingContext2D;
  renderFreehand(ctx, shape);
  return out;
}

function distance(x: number, y: number, segments: Segment[]): number {
  let best = Infinity;
  for (const [[x0, y0], [x1, y1]] of segments) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = dx * dx + dy * dy;
    const t = len > 0 ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(x - x0 - t * dx, y - y0 - t * dy));
  }
  return best;
}

/** A seeded generator (mulberry32), so a failure repeats */
function random(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 2 to 40 points, smooth or linear, open or closed, some points repeated */
function stroke(rand: () => number, spread: number): FreehandShape {
  const count = 2 + Math.floor(rand() * 39);
  const points: { x: number; y: number }[] = [];
  for (let i = 0; i < count; i++) {
    const previous = points[points.length - 1];
    points.push(previous && rand() < 0.2 ? { ...previous } : { x: rand() * spread, y: rand() * spread });
  }
  return freehand({
    points,
    closed: rand() < 0.5,
    pathMode: rand() < 0.5 ? "linear" : "smooth",
  });
}

describe("the hit test follows the path the renderer strokes", () => {
  // Half the width 0.5, no tolerance besides it: the tightest reach that is over FLATNESS
  const REACH = 0.5;
  const hit = (x: number, y: number, shape: FreehandShape): boolean =>
    hitTestShape({ x, y }, shape, 0).onStroke;

  test.each([30, 300, 3000])("generated strokes within %i units", (spread) => {
    const rand = random(spread);
    for (let n = 0; n < 40; n++) {
      const shape = stroke(rand, spread);
      const segments = drawnSegments(shape);
      const label = JSON.stringify({ n, ...shape });
      for (let k = 0; k < 60; k++) {
        const [[x0, y0], [x1, y1]] = segments[Math.floor(rand() * segments.length)]!;
        const t = rand();
        const x = x0 + (x1 - x0) * t;
        const y = y0 + (y1 - y0) * t;
        // on the drawn path
        expect(hit(x, y, shape), `${label} at ${x},${y}`).toBe(true);
        // near it: a miss beyond the reach, a hit within it, FLATNESS either way
        const angle = rand() * 2 * Math.PI;
        const r = rand() * 6 * REACH;
        const px = x + r * Math.cos(angle);
        const py = y + r * Math.sin(angle);
        const d = distance(px, py, segments);
        const slack = FLATNESS + ORACLE_FLATNESS;
        if (d > REACH + slack) expect(hit(px, py, shape), `${label} at ${px},${py}, ${d} off`).toBe(false);
        if (d < REACH - slack) expect(hit(px, py, shape), `${label} at ${px},${py}, ${d} off`).toBe(true);
      }
    }
  });

  test("a wide bend of a large stroke is hit all along", () => {
    const shape = freehand({
      points: [
        { x: 0, y: 0 },
        { x: 4000, y: 0 },
        { x: 4000, y: 4000 },
      ],
    });
    // the curve at t = 15/16
    expect(hit(3984.375, 1757.8125, shape)).toBe(true);
  });
});

describe("selecting a freehand stroke in the engine", () => {
  let destroy: (() => void) | undefined;
  afterEach(() => {
    destroy?.();
    destroy = undefined;
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
  });

  test("a press on the curve selects it, a press on the chord away from it does not", () => {
    const mounted = mountDoodl({}, 500, 500);
    destroy = mounted.destroy;
    const { doodl, canvas } = mounted;
    doodl.addShape(
      freehand({
        points: [
          { x: 20, y: 20 },
          { x: 420, y: 20 },
          { x: 420, y: 420 },
        ],
      })
    );
    doodl.setTool("select");

    // on the straight line from the first point to the second, 15 above the curve
    click(canvas, 220, 20);
    expect(doodl.getSelectedIds()).toEqual([]);
    // the curve at t = 0.5
    click(canvas, 320, 70);
    expect(doodl.getSelectedIds()).toEqual(["f"]);
  });
});
