/**
 * A freehand stroke is hit along the curve the renderer draws, not along the
 * straight lines between its points.
 */

import { beforeAll, describe, expect, test } from "vitest";
import { hitTestShape } from "../shapes/common/dispatch";
import { hitTestFreehandStroke } from "../shapes/freehand/hit-test";
import { freehandOutline } from "../shapes/freehand/outline";
import { registerBuiltinShapes } from "../shapes/register-builtins";
import type { FreehandShape } from "../shapes/freehand/types";

beforeAll(() => {
  registerBuiltinShapes();
});

// Far-apart points that the renderer draws as one wide bend: from (0, 0) with
// the control (400, 0) to the mid-point (400, 200), then straight to (400, 400).
// At t = 0.5 the curve is at (300, 50), 50 off the straight line from (0, 0) to
// (400, 0); at x = 200 it is about 15 below that line.
const POINTS = [
  { x: 0, y: 0 },
  { x: 400, y: 0 },
  { x: 400, y: 400 },
];

function freehand(over: Partial<FreehandShape> = {}): FreehandShape {
  return {
    id: "f",
    type: "freehand",
    points: POINTS,
    closed: false,
    style: { stroke: "#000", strokeWidth: 2, fill: "none" },
    ...over,
  } as FreehandShape;
}

const hit = (x: number, y: number, shape: FreehandShape, tolerance = 4): boolean =>
  hitTestShape({ x, y }, shape, tolerance).hit;

describe("a smooth freehand is hit along its drawn curve", () => {
  test("a click on the visible curve between two far-apart points hits", () => {
    expect(hit(300, 50, freehand())).toBe(true);
    // a point of the curve at t = 0.25: (175, 12.5)
    expect(hit(175, 12.5, freehand())).toBe(true);
  });

  test("a click on the chord, off the curve, misses", () => {
    // on the straight line between the points, about 15 from the curve
    expect(hit(200, 0, freehand())).toBe(false);
    expect(hit(350, 0, freehand())).toBe(false);
  });

  test("the tolerance and the stroke width still reach", () => {
    // (175, 12.5) is on the curve; 4 off it is inside 1 + 4, 8 off it is not
    expect(hit(175, 12.5 + 4, freehand())).toBe(true);
    expect(hit(175, 12.5 + 8, freehand())).toBe(false);
    // a thicker stroke widens the reach
    expect(hit(175, 12.5 + 8, freehand({ style: { stroke: "#000", strokeWidth: 20, fill: "none" } }))).toBe(true);
  });

  test("screenSpaceStroke measures the drawn width, on the curve", () => {
    const shape = freehand({
      style: { stroke: "#000", strokeWidth: 20, fill: "none", screenSpaceStroke: true },
    });
    // at scale 2 the stroke is 10 units wide: half 5, no tolerance
    const at = (x: number, y: number): boolean =>
      hitTestShape({ x, y }, shape, 0, undefined, { scale: 2 }).hit;
    expect(at(300, 50)).toBe(true);
    expect(at(300, 50 + 4)).toBe(true);
    expect(at(300, 50 + 8)).toBe(false);
    expect(at(200, 0)).toBe(false);
  });

  test("a point out of the box of the points misses; just in reach of its edge hits", () => {
    expect(hit(-50, 0, freehand())).toBe(false);
    expect(hit(0, -4, freehand())).toBe(true);
    expect(hit(0, -8, freehand())).toBe(false);
  });

  test("the straight run to the last point and a closed path's closing line are hit", () => {
    expect(hit(400, 300, freehand())).toBe(true);
    const closed = freehand({ closed: true, style: { stroke: "#000", strokeWidth: 2, fill: "none" } });
    // the closing line from (400, 400) back to (0, 0)
    expect(hit(200, 200, closed)).toBe(true);
    expect(hit(200, 200, freehand())).toBe(false);
  });

  test("two points are one straight line", () => {
    const two = freehand({ points: POINTS.slice(0, 2) });
    expect(hit(200, 0, two)).toBe(true);
    expect(hit(200, 20, two)).toBe(false);
  });
});

describe("a linear freehand is hit along straight segments", () => {
  test("the chord hits and the curve's bulge does not", () => {
    const linear = freehand({ pathMode: "linear" });
    expect(hit(200, 0, linear)).toBe(true);
    expect(hit(350, 0, linear)).toBe(true);
    expect(hit(300, 50, linear)).toBe(false);
    expect(hit(400, 300, linear)).toBe(true);
  });

  test("a closed linear path hits its closing line", () => {
    const closed = freehand({ pathMode: "linear", closed: true });
    expect(hit(200, 200, closed)).toBe(true);
  });
});

describe("freehandOutline", () => {
  test("a smooth outline starts and ends at the path's ends and passes the curve's mid-point", () => {
    const outline = freehandOutline({ points: POINTS, closed: false });
    expect(outline.slice(0, 2)).toEqual([0, 0]);
    expect(outline.slice(-2)).toEqual([400, 400]);
    const pairs: string[] = [];
    for (let i = 0; i < outline.length; i += 2) pairs.push(`${outline[i]},${outline[i + 1]}`);
    expect(pairs).toContain("300,50");
  });

  test("a linear outline is the vertices, closed back to the first", () => {
    expect(freehandOutline({ points: POINTS, closed: false, pathMode: "linear" })).toEqual([
      0, 0, 400, 0, 400, 400,
    ]);
    expect(freehandOutline({ points: POINTS, closed: true, pathMode: "linear" })).toEqual([
      0, 0, 400, 0, 400, 400, 0, 0,
    ]);
  });

  test("the buffer is reused between calls", () => {
    const a = freehandOutline({ points: POINTS, closed: false });
    const b = freehandOutline({ points: POINTS.slice(0, 2), closed: false, pathMode: "linear" });
    expect(b).toBe(a);
    expect(b).toEqual([0, 0, 400, 0]);
  });
});

describe("hitTestFreehandStroke", () => {
  test("keeps its old arguments; the path mode comes last", () => {
    expect(hitTestFreehandStroke({ x: 200, y: 0 }, POINTS, false, 2, 4)).toBe(false);
    expect(hitTestFreehandStroke({ x: 200, y: 0 }, POINTS, false, 2, 4, "linear")).toBe(true);
    expect(hitTestFreehandStroke({ x: 0, y: 0 }, [POINTS[0]!], false)).toBe(false);
  });
});
