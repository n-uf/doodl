import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { OrientedBox, Point } from "../contracts";
import { getBoxBounds, getBoxCorners, isPointInBox, normalizeAngle, rotatePoint, unionBounds } from "../kernel/geometry";

const anyLength = fc.double({ min: 0, max: 1000, noNaN: true });
const anyPlace = fc.double({ min: -1000, max: 1000, noNaN: true });
const anyAngle = fc.double({ min: -Math.PI, max: Math.PI, minExcluded: true, noNaN: true });
const anyPoint: fc.Arbitrary<Point> = fc.record({ x: anyPlace, y: anyPlace });
const anyBox: fc.Arbitrary<OrientedBox> = fc.record({ cx: anyPlace, cy: anyPlace, width: anyLength, height: anyLength, rotation: anyAngle });

const closeTo = (point: Point, x: number, y: number): void => {
  expect(point.x).toBeCloseTo(x, 6);
  expect(point.y).toBeCloseTo(y, 6);
};

describe("rotatePoint", () => {
  it("turns clockwise on screen, where y points down", () => {
    closeTo(rotatePoint({ x: 10, y: 0 }, { x: 0, y: 0 }, Math.PI / 2), 0, 10);
    closeTo(rotatePoint({ x: 3, y: 1 }, { x: 2, y: 1 }, Math.PI), 1, 1);
  });

  it("comes back, and keeps the distance", async () => {
    await fc.assert(
      fc.property(anyPoint, anyPoint, anyAngle, (point, origin, angle) => {
        const turned = rotatePoint(point, origin, angle);
        const back = rotatePoint(turned, origin, -angle);
        closeTo(back, point.x, point.y);
        expect(Math.hypot(turned.x - origin.x, turned.y - origin.y)).toBeCloseTo(Math.hypot(point.x - origin.x, point.y - origin.y), 6);
      })
    );
  });

  it("does not turn by what is no angle", () => {
    for (const angle of [0, NaN, Infinity]) expect(rotatePoint({ x: 3, y: 4 }, { x: 1, y: 1 }, angle)).toEqual({ x: 3, y: 4 });
  });
});

describe("normalizeAngle", () => {
  it("gives the same direction in (-π, π]", async () => {
    await fc.assert(
      fc.property(fc.double({ min: -100, max: 100, noNaN: true }), (angle) => {
        const result = normalizeAngle(angle);
        expect(result).toBeGreaterThan(-Math.PI);
        expect(result).toBeLessThanOrEqual(Math.PI);
        expect(Math.cos(result)).toBeCloseTo(Math.cos(angle), 9);
        expect(Math.sin(result)).toBeCloseTo(Math.sin(angle), 9);
      })
    );
  });

  it("has one value for half a turn", () => {
    expect([-Math.PI, Math.PI, 3 * Math.PI, -3 * Math.PI].map(normalizeAngle)).toEqual([Math.PI, Math.PI, Math.PI, Math.PI]);
    expect([0, NaN, -Infinity].map(normalizeAngle)).toEqual([0, 0, 0]);
  });
});

describe("a turned box", () => {
  it("has its corners in the order nw, ne, se, sw", () => {
    const box = { cx: 10, cy: 20, width: 8, height: 4 };
    expect(getBoxCorners({ ...box, rotation: 0 })).toEqual([{ x: 6, y: 18 }, { x: 14, y: 18 }, { x: 14, y: 22 }, { x: 6, y: 22 }]);
    const [nw, ne] = getBoxCorners({ ...box, rotation: Math.PI / 2 });
    closeTo(nw, 12, 16);
    closeTo(ne, 12, 24);
  });

  it("is bounded exactly", () => {
    expect(getBoxBounds({ cx: 10, cy: 20, width: 8, height: 4, rotation: 0 })).toEqual({ x: 6, y: 18, width: 8, height: 4 });
    const diamond = getBoxBounds({ cx: 0, cy: 0, width: 10, height: 10, rotation: Math.PI / 4 });
    expect(diamond.width).toBeCloseTo(Math.SQRT2 * 10, 9);
    expect(diamond.x).toBeCloseTo(-Math.SQRT2 * 5, 9);
  });

  it("holds its corners, its centre and what is between, and its bounds hold them too", async () => {
    await fc.assert(
      fc.property(anyBox, fc.double({ min: 0, max: 1, noNaN: true }), (box, share) => {
        const bounds = getBoxBounds(box);
        for (const corner of getBoxCorners(box)) {
          const point = { x: box.cx + (corner.x - box.cx) * share, y: box.cy + (corner.y - box.cy) * share };
          expect(isPointInBox(point, box)).toBe(true);
          expect(isPointInBox(point, { cx: bounds.x + bounds.width / 2, cy: bounds.y + bounds.height / 2, width: bounds.width, height: bounds.height, rotation: 0 })).toBe(true);
        }
      })
    );
  });

  it("holds a point exactly if the turned-back point is in the box that is not turned", async () => {
    await fc.assert(
      fc.property(anyBox, anyPoint, (box, offset) => {
        const flat = { x: box.cx + offset.x, y: box.cy + offset.y };
        const [dx, dy] = [Math.abs(offset.x) - box.width / 2, Math.abs(offset.y) - box.height / 2];
        fc.pre(Math.abs(dx) > 1e-6 && Math.abs(dy) > 1e-6);
        expect(isPointInBox(rotatePoint(flat, { x: box.cx, y: box.cy }, box.rotation), box)).toBe(dx < 0 && dy < 0);
      })
    );
  });

  it("is reached from as far as the tolerance, round the corners", () => {
    const box = { cx: 0, cy: 0, width: 10, height: 10, rotation: 0 };
    expect(isPointInBox({ x: 8, y: 0 }, box, 3)).toBe(true);
    expect(isPointInBox({ x: 8.1, y: 0 }, box, 3)).toBe(false);
    expect(isPointInBox({ x: 8, y: 8 }, box, 3)).toBe(false);
    expect(isPointInBox({ x: 7, y: 7 }, box, 3)).toBe(true);
  });

  it("stays finite whatever it is given, and holds no point that is not finite", () => {
    const broken = { cx: 1, cy: NaN, width: Infinity, height: 4, rotation: NaN };
    expect(getBoxBounds(broken)).toEqual({ x: 1, y: -2, width: 0, height: 4 });
    expect(isPointInBox({ x: 1, y: 0 }, broken)).toBe(true);
    expect(isPointInBox({ x: NaN, y: 0 }, { cx: 0, cy: 0, width: 4, height: 4, rotation: 1 }, 5)).toBe(false);
  });
});

describe("unionBounds", () => {
  it("is the smallest box around all, or null", () => {
    expect(unionBounds([])).toBeNull();
    expect(unionBounds([{ x: 1, y: 2, width: 3, height: 4 }, { x: -1, y: 5, width: 1, height: 5 }])).toEqual({ x: -1, y: 2, width: 5, height: 8 });
    expect(unionBounds([{ x: 5, y: 5, width: 0, height: 0 }])).toEqual({ x: 5, y: 5, width: 0, height: 0 });
  });

  it("leaves out a box that is not finite", () => {
    const good = { x: 1, y: 2, width: 3, height: 4 };
    expect(unionBounds([{ ...good, x: NaN }, good, { ...good, width: Infinity }])).toEqual(good);
    expect(unionBounds([{ ...good, y: -Infinity }])).toBeNull();
  });
});
