import { describe, expect, it } from "vitest";
import type { Point, PolygonShape } from "../contracts";
import { createPolygon, polygonShape } from "../shapes/polygon";
import { NO_KEYS, paintedBy } from "../shapes/__tests__/harness";

const SQUARE: readonly Point[] = [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 40 }, { x: 0, y: 40 }];
const polygon = (points: readonly Point[] = SQUARE, style: PolygonShape["style"] = { fill: "#f00", stroke: "#000" }): PolygonShape => createPolygon({ points, style });

describe("a polygon's vertices", () => {
  it("are handles in vertex mode only, with one on the middle of each side", () => {
    const shape = polygon();
    expect(polygonShape.capabilities?.editModes).toEqual(["vertex"]);
    expect(polygonShape.getHandles!(shape, "select")).toEqual([]);
    const handles = polygonShape.getHandles!(shape, "vertex");
    expect(handles.map(({ id, kind }) => `${id} ${kind}`)).toEqual([
      "v0 vertex", "v1 vertex", "v2 vertex", "v3 vertex", "m0 midpoint", "m1 midpoint", "m2 midpoint", "m3 midpoint",
    ]);
    expect(handles.at(-1)!.point).toEqual({ x: 0, y: 20 });
  });

  it("are moved", () => {
    const shape = polygon();
    const moved = polygonShape.applyHandle!(shape, "v2", { x: 60, y: 70 }, NO_KEYS);
    expect(moved.points).toEqual([SQUARE[0], SQUARE[1], { x: 60, y: 70 }, SQUARE[3]]);
    expect(shape.points).toBe(SQUARE);
  });

  it("are added on a side, the last one too", () => {
    const add = (id: string) => polygonShape.applyHandle!(polygon(), id, { x: 1, y: 2 }, NO_KEYS).points;
    expect(add("m0")).toEqual([SQUARE[0], { x: 1, y: 2 }, ...SQUARE.slice(1)]);
    expect(add("m3")).toEqual([...SQUARE, { x: 1, y: 2 }]);
  });

  it("are deleted down to three", () => {
    const three = polygonShape.deleteHandle!(polygon(), "v1")!;
    expect(three.points).toEqual([SQUARE[0], SQUARE[2], SQUARE[3]]);
    expect(polygonShape.deleteHandle!(three, "v1")).toBeNull();
    expect(polygonShape.deleteHandle!(polygon(), "m1")).toBeNull();
  });

  it("that are not there change nothing", () => {
    const shape = polygon();
    for (const id of ["v4", "m9", "x1", "v", "v-1", ""]) {
      expect(polygonShape.applyHandle!(shape, id, { x: 1, y: 2 }, NO_KEYS)).toBe(shape);
      expect(polygonShape.deleteHandle!(shape, id)).toBeNull();
    }
  });
});

describe("a polygon", () => {
  it("is painted closed", () => {
    const [fill, stroke] = paintedBy(polygon());
    expect([fill!.op, stroke!.op]).toEqual(["fill", "stroke"]);
    expect(stroke!.parts).toEqual([[...SQUARE, SQUARE[0]]]);
    expect(stroke!.state.lineJoin).toBe("miter");
  });

  it("is hit where a canvas fills it: a star has no hole", () => {
    const star = polygon([0, 2, 4, 1, 3].map((i) => ({ x: 50 * Math.sin((i * 2 * Math.PI) / 5), y: -50 * Math.cos((i * 2 * Math.PI) / 5) })));
    expect(polygonShape.hitTest(star, { x: 0, y: 0 }, 0)).toEqual({ hit: true, part: "fill" });
    expect(polygonShape.hitTest(star, { x: 0, y: 40 }, 0).hit).toBe(false);
    const line = polygon(SQUARE, { fill: "none", stroke: "#000", strokeWidth: 2 });
    expect(polygonShape.hitTest(line, { x: 20, y: 20 }, 3).hit).toBe(false);
    expect(polygonShape.hitTest(line, { x: 0, y: 20 }, 0)).toEqual({ hit: true, part: "stroke" });
  });

  it("has bounds that hold a mitred tip, up to the miter limit", () => {
    // the angle at the tip is 2 * atan(1/2)
    const tip: readonly Point[] = [{ x: 0, y: 0 }, { x: 20, y: 40 }, { x: 40, y: 0 }];
    const bottom = (style: PolygonShape["style"]): number => {
      const { y, height } = polygonShape.getAABB(polygon(tip, { stroke: "#000", strokeWidth: 4, ...style }));
      return y + height;
    };
    expect(bottom({})).toBeCloseTo(40 + 2 * Math.sqrt(5));
    expect(bottom({ strokeLineJoin: "round" })).toBeCloseTo(42);
    expect(bottom({ miterLimit: 2 })).toBeCloseTo(42);
  });

  it("needs three vertices", () => {
    expect(polygonShape.validate(polygon(SQUARE.slice(0, 2)))).toBe(false);
    expect(polygonShape.validate(polygon(SQUARE.slice(0, 3)))).toBe(true);
  });
});
