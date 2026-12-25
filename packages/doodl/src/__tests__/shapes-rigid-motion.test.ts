/** Property test 3 of the v2 council: a shape that is moved, turned or scaled stays the same shape. */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { OrientedBox, Point } from "../contracts";
import { rotatePoint } from "../kernel/geometry";
import { anyAngle, anyPoint, anyShape, halfWide, schema, type StandardShape, TYPES } from "../shapes/__tests__/harness";
import { createEllipse } from "../shapes/ellipse";

const ORIGIN: Point = { x: 0, y: 0 };
const EPSILON = 1e-6;

/** All numbers of two values are the same, but for rounding. */
function expectClose(actual: unknown, expected: unknown, epsilon = EPSILON): void {
  if (typeof expected === "number") expect(Math.abs((actual as number) - expected), `${String(actual)} is not ${expected}`).toBeLessThanOrEqual(epsilon);
  else if (typeof expected === "object" && expected !== null) {
    for (const [name, value] of Object.entries(expected)) expectClose((actual as Record<string, unknown>)[name], value, epsilon);
  } else expect(actual).toEqual(expected);
}

/** The angle does not matter where it is π in one and nearly -π in the other. */
function expectSameBox(actual: OrientedBox, expected: OrientedBox): void {
  const { rotation: a, ...place } = actual;
  const { rotation: b, ...expectedPlace } = expected;
  expectClose(place, expectedPlace);
  expectClose({ cos: Math.cos(a), sin: Math.sin(a) }, { cos: Math.cos(b), sin: Math.sin(b) });
}

const obb = (shape: StandardShape): OrientedBox => schema.getDef(shape.type)!.getOBB(shape, halfWide);
const isHit = (shape: StandardShape, point: Point, tolerance = 0): boolean => schema.hitTest(shape, point, { tolerance, measure: halfWide }).hit;

/** Points in the box of a shape and around it, as parts of its size: some hit it and some do not. */
const anyPlace = fc.array(fc.tuple(fc.double({ min: -0.7, max: 0.7, noNaN: true }), fc.double({ min: -0.7, max: 0.7, noNaN: true })), { minLength: 4, maxLength: 12 });
const placesIn = (shape: StandardShape, places: readonly (readonly [number, number])[]): readonly Point[] => {
  const { cx, cy, width, height, rotation } = obb(shape);
  return places.map(([u, v]) => rotatePoint({ x: cx + u * width, y: cy + v * height }, { x: cx, y: cy }, rotation));
};
/** Whether a hit does not hang on the last digits: it is the same a little nearer and a little farther. */
const isClear = (shape: StandardShape, point: Point): boolean => {
  const { cx, cy } = obb(shape);
  // (a hole at the center narrower than the steps below: they go right across it, so the center is asked too)
  if (Math.hypot(point.x - cx, point.y - cy) <= 1e-4 && isHit(shape, { x: cx, y: cy }) !== isHit(shape, point)) return false;
  return isHit(shape, point, 1e-4) === isHit(shape, point, 2e-4) && isHit(shape, point, 0) === isHit(shape, point, 1e-4) && [1e-4, -1e-4].every((d) => isHit(shape, { x: point.x + d, y: point.y }) === isHit(shape, point) && isHit(shape, { x: point.x, y: point.y + d }) === isHit(shape, point));
};

describe.each(TYPES)("%s", (type) => {
  const shapes = anyShape(type);

  it("is valid when it is made, and after a save", async () => {
    await fc.assert(
      fc.property(shapes, (shape) => {
        expect(schema.validate(shape)).toBe(true);
        expect(schema.validate(JSON.parse(JSON.stringify(shape)))).toBe(true);
      })
    );
  });

  it("moves with its bounds and its hits", async () => {
    await fc.assert(
      fc.property(shapes, anyPoint, anyPlace, (shape, { x: dx, y: dy }, places) => {
        const moved = schema.transform(shape, { kind: "translate", dx, dy }, halfWide);
        const box = obb(shape);
        expectSameBox(obb(moved), { ...box, cx: box.cx + dx, cy: box.cy + dy });
        const bounds = schema.bounds(shape, halfWide);
        expectClose(schema.bounds(moved, halfWide), { ...bounds, x: bounds.x + dx, y: bounds.y + dy });
        for (const point of placesIn(shape, places)) {
          if (isClear(shape, point)) expect(isHit(moved, { x: point.x + dx, y: point.y + dy })).toBe(isHit(shape, point));
        }
      })
    );
  });

  it("is where it was after a turn and the same turn back", async () => {
    await fc.assert(
      fc.property(shapes, anyPoint, anyAngle, (shape, origin, deltaRad) => {
        const turned = schema.transform(shape, { kind: "rotate", origin, deltaRad }, halfWide);
        expect(schema.validate(turned)).toBe(true);
        const back = schema.transform(turned, { kind: "rotate", origin, deltaRad: -deltaRad }, halfWide);
        expectSameBox(obb(back), obb(shape));
        // the geometry itself too, not only its box
        const { rotation: _, ...fields } = shape as StandardShape & { rotation?: number };
        expectClose(back, fields);
      })
    );
  });

  // (the boxes of a text markup stay upright, as the text of the page does: see the next test)
  it.skipIf(type === "text-markup")("is hit where it was hit before, when the point turns with it", async () => {
    await fc.assert(
      fc.property(shapes, anyAngle, anyPlace, (shape, deltaRad, places) => {
        const turned = schema.transform(shape, { kind: "rotate", origin: ORIGIN, deltaRad }, halfWide);
        for (const point of placesIn(shape, places)) {
          // (a curve in pieces has the same pieces after a turn, so this holds for them as well)
          if (isClear(shape, point)) expect(isHit(turned, rotatePoint(point, ORIGIN, deltaRad))).toBe(isHit(shape, point));
        }
      })
    );
  });

  it("keeps a box for a box that is resized, and scales evenly", async () => {
    await fc.assert(
      fc.property(shapes, anyPoint, fc.double({ min: 0.3, max: 3, noNaN: true }), (shape, origin, by) => {
        const scaled = schema.transform(shape, { kind: "scale", origin, sx: by, sy: by }, halfWide);
        expect(schema.validate(scaled)).toBe(true);
        const box = obb(shape);
        const even = { cx: origin.x + (box.cx - origin.x) * by, cy: origin.y + (box.cy - origin.y) * by, width: box.width * by, height: box.height * by, rotation: box.rotation };
        // (letters are at least 1 high)
        if (shape.type !== "text" || shape.fontSize * by >= 1) expectSameBox(obb(scaled), even);
        const resized = schema.transform(shape, { kind: "resizeOBB", box: even, flipX: false, flipY: false }, halfWide);
        if (shape.type !== "text" || shape.fontSize * by >= 1) expectSameBox(obb(resized), even);
      })
    );
  });

  it("has finite bounds around its box, whatever is done to it", async () => {
    await fc.assert(
      fc.property(shapes, anyAngle, fc.double({ min: -3, max: 3, noNaN: true }), fc.double({ min: -3, max: 3, noNaN: true }), (shape, deltaRad, sx, sy) => {
        const turned = schema.transform(shape, { kind: "rotate", origin: ORIGIN, deltaRad }, halfWide);
        const changed = schema.transform(turned, { kind: "scale", origin: ORIGIN, sx, sy }, halfWide);
        const { x, y, width, height } = schema.bounds(changed, halfWide);
        for (const value of [x, y, width, height, ...Object.values(obb(changed))]) expect(Number.isFinite(value)).toBe(true);
        const { cx, cy } = obb(changed);
        expect(cx >= x - EPSILON && cx <= x + width + EPSILON && cy >= y - EPSILON && cy <= y + height + EPSILON).toBe(true);
      })
    );
  });
});

describe("a hole at the center", () => {
  // (CI, seed 528093818: a stroked ellipse so small that its stroke leaves a hole of about 1e-16 in the middle)
  it("is not a clear place", () => {
    const radius = 1 + Number.EPSILON;
    const shape = createEllipse({ cx: 0, cy: 0, rx: radius, ry: radius, style: { stroke: "#123456" } });
    // (the place that was drawn, as parts of the height: just out of the hole, and on the center once moved by -4)
    const point = { x: 0, y: -1.1102230257353797e-16 * (2 * radius) };
    expect(isHit(shape, point)).not.toBe(isHit(shape, ORIGIN));
    expect(isClear(shape, point)).toBe(false);
  });
});

describe("text-markup", () => {
  it("goes along with a turn and stays upright", async () => {
    await fc.assert(
      fc.property(anyShape("text-markup"), anyAngle, (shape, deltaRad) => {
        const turned = schema.transform(shape, { kind: "rotate", origin: ORIGIN, deltaRad });
        const { cx, cy, width, height } = obb(shape);
        const center = rotatePoint({ x: cx, y: cy }, ORIGIN, deltaRad);
        expectSameBox(obb(turned), { cx: center.x, cy: center.y, width, height, rotation: 0 });
        if (isClear(shape, { x: cx, y: cy })) expect(isHit(turned, center)).toBe(isHit(shape, { x: cx, y: cy }));
      })
    );
  });
});
