import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { HandleName, OrientedBox } from "../contracts";
import { getBoxCorners, rotatePoint } from "../kernel/geometry";
import { getHandleCursor, hitTestHandle, listHandles } from "../view/handles";

const box: OrientedBox = { cx: 100, cy: 100, width: 80, height: 60, rotation: 0 };

describe("hitTestHandle", () => {
  it("finds the eight handles of a box and the one that turns it", () => {
    const places: Record<HandleName, [number, number]> = {
      nw: [60, 70],
      n: [100, 70],
      ne: [140, 70],
      e: [140, 100],
      se: [140, 130],
      s: [100, 130],
      sw: [60, 130],
      w: [60, 100],
      rotate: [100, 46],
    };
    for (const [name, [x, y]] of Object.entries(places)) expect(hitTestHandle(box, { x, y })).toBe(name);
    expect(hitTestHandle(box, { x: 100, y: 100 })).toBeNull();
    expect(hitTestHandle(box, { x: 100, y: 46 }, { rotatable: false })).toBeNull();
  });

  it("reaches as far on screen at every scale", () => {
    // half of the handle's 9 px, and 5 px around it
    expect(hitTestHandle(box, { x: 149.4, y: 100 })).toBe("e");
    expect(hitTestHandle(box, { x: 149.6, y: 100 })).toBeNull();
    expect(hitTestHandle(box, { x: 149.4, y: 100 }, { scale: 2 })).toBeNull();
    expect(hitTestHandle(box, { x: 144.7, y: 100 }, { scale: 2 })).toBe("e");
    expect(hitTestHandle(box, { x: 155, y: 100 }, { tolerance: 16 })).toBe("e");
  });

  it("finds each handle where it is on a turned box", async () => {
    const anyBox = fc.record({
      cx: fc.double({ min: -500, max: 500, noNaN: true }),
      cy: fc.double({ min: -500, max: 500, noNaN: true }),
      width: fc.double({ min: 0, max: 500, noNaN: true }),
      height: fc.double({ min: 0, max: 500, noNaN: true }),
      rotation: fc.double({ min: -Math.PI, max: Math.PI, minExcluded: true, noNaN: true }),
    });
    await fc.assert(
      fc.property(anyBox, fc.constantFrom(0.25, 1, 3), (turned, scale) => {
        for (const { name, point } of listHandles(turned, { scale })) {
          const hit = hitTestHandle(turned, point, { scale });
          expect(hit).not.toBeNull();
          // (on a box of no size several handles are in one place)
          if (Math.min(turned.width, turned.height) * scale > 1) expect(hit).toBe(name);
        }
      })
    );
  });

  it("leaves the middle of a small box free to move it by", () => {
    const small = { ...box, width: 9, height: 9 };
    expect(hitTestHandle(small, { x: 100, y: 100 })).toBeNull();
    expect(hitTestHandle(small, { x: 96, y: 96 })).toBe("nw");
  });

  it("has no side handles where they would cover the corners, or where only the proportions may be kept", () => {
    expect(listHandles({ ...box, height: 10 }).map(({ name }) => name)).toEqual(["n", "ne", "se", "s", "sw", "nw", "rotate"]);
    expect(listHandles(box, { cornersOnly: true, rotatable: false }).map(({ name }) => name)).toEqual(["ne", "se", "sw", "nw"]);
    expect(listHandles(box, { resizable: false }).map(({ name }) => name)).toEqual(["rotate"]);
  });

  it("puts the corner handles on the corners", () => {
    const turned = { ...box, rotation: 1 };
    const [nw] = getBoxCorners(turned);
    const placed = listHandles(turned).find(({ name }) => name === "nw")!.point;
    expect(placed.x).toBeCloseTo(nw.x, 9);
    expect(placed.y).toBeCloseTo(nw.y, 9);
    const below = listHandles(turned, { rotateBelow: true }).at(-1)!.point;
    const expected = rotatePoint({ x: 100, y: 154 }, { x: 100, y: 100 }, 1);
    expect(below.x).toBeCloseTo(expected.x, 9);
    expect(below.y).toBeCloseTo(expected.y, 9);
  });
});

describe("getHandleCursor", () => {
  it("points the way a handle pulls", () => {
    expect((["n", "ne", "e", "se", "s", "sw", "w", "nw"] as const).map((name) => getHandleCursor(name))).toEqual(
      ["ns", "nesw", "ew", "nwse", "ns", "nesw", "ew", "nwse"].map((way) => `${way}-resize`)
    );
    expect(getHandleCursor("rotate", 1)).toBe("grab");
  });

  it("turns with the box, by the nearest eighth", () => {
    expect(getHandleCursor("n", Math.PI / 4)).toBe("nesw-resize");
    expect(getHandleCursor("n", Math.PI / 2)).toBe("ew-resize");
    expect(getHandleCursor("e", -Math.PI / 4)).toBe("nesw-resize");
    expect(getHandleCursor("nw", Math.PI)).toBe("nwse-resize");
    expect(getHandleCursor("nw", -Math.PI / 2)).toBe("nesw-resize");
    expect(getHandleCursor("n", 0.3)).toBe("ns-resize");
    expect(getHandleCursor("n", NaN)).toBe("ns-resize");
  });
});
