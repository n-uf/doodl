import { describe, expect, it } from "vitest";
import {
  MAX_SCALE,
  MIN_SCALE,
  anchorScale,
  anchorToViewport,
  clampScale,
  crossesBreakpoint,
  viewportToAnchor,
} from "../project";

describe("anchorScale: current anchor width / recorded box width, clamped 0.5-2", () => {
  it.each([
    // [current, recorded, expected]
    [216, 216, 1],
    [108, 216, 0.5],
    [432, 216, 2],
    [162, 216, 0.75],
    [324, 216, 1.5],
    [50, 216, MIN_SCALE], // would be ~0.23: clamped up
    [1000, 216, MAX_SCALE], // would be ~4.6: clamped down
  ])("anchorScale(%d, %d) = %d", (current, recorded, expected) => {
    expect(anchorScale(current, recorded)).toBeCloseTo(expected, 10);
  });

  it.each([
    [0, 216],
    [216, 0],
    [-5, 216],
    [Number.NaN, 216],
    [216, Number.POSITIVE_INFINITY * 0],
  ])("falls back to 1 for unusable widths (%d, %d)", (current, recorded) => {
    expect(anchorScale(current, recorded)).toBe(1);
  });

  it("clampScale holds the limits", () => {
    expect(clampScale(0.1)).toBe(0.5);
    expect(clampScale(9)).toBe(2);
    expect(clampScale(1.25)).toBe(1.25);
  });
});

describe("anchor px <-> viewport px", () => {
  const anchor = { x: 100, y: 300, width: 432 };

  it("places an anchor-px point at the anchor's top-left, scaled", () => {
    expect(anchorToViewport({ x: 0, y: 0 }, anchor, 1)).toEqual({ x: 100, y: 300 });
    expect(anchorToViewport({ x: 108, y: 24 }, anchor, 1)).toEqual({ x: 208, y: 324 });
    expect(anchorToViewport({ x: 108, y: 24 }, anchor, 2)).toEqual({ x: 316, y: 348 });
    expect(anchorToViewport({ x: 108, y: 24 }, anchor, 0.5)).toEqual({ x: 154, y: 312 });
  });

  it("takes a viewport point back to anchor px", () => {
    expect(viewportToAnchor({ x: 208, y: 324 }, anchor, 1)).toEqual({ x: 108, y: 24 });
    expect(viewportToAnchor({ x: 316, y: 348 }, anchor, 2)).toEqual({ x: 108, y: 24 });
    expect(viewportToAnchor({ x: 154, y: 312 }, anchor, 0.5)).toEqual({ x: 108, y: 24 });
  });

  it("round-trips at any scale", () => {
    const point = { x: 37.5, y: 12.25 };
    for (const scale of [0.5, 0.8, 1, 1.7, 2]) {
      const back = viewportToAnchor(anchorToViewport(point, anchor, scale), anchor, scale);
      expect(back.x).toBeCloseTo(point.x, 10);
      expect(back.y).toBeCloseTo(point.y, 10);
    }
  });

  it("golden case: a note made on a 216 px button, shown on a 108 px one", () => {
    // Recorded box 216 wide; the button is now 108 wide at (20, 90): scale 0.5.
    const scale = anchorScale(108, 216);
    expect(scale).toBe(0.5);
    // The ellipse centre (108, 24) lands at (20 + 54, 90 + 12).
    expect(anchorToViewport({ x: 108, y: 24 }, { x: 20, y: 90, width: 108 }, scale)).toEqual({ x: 74, y: 102 });
  });
});

describe("crossesBreakpoint (640 px)", () => {
  it.each([
    [1440, 390, true],
    [390, 1440, true],
    [1440, 1280, false],
    [390, 600, false],
    [639, 640, true],
    [640, 641, false],
  ])("recorded %d, now %d -> %s", (recorded, current, expected) => {
    expect(crossesBreakpoint(recorded, current)).toBe(expected);
  });
});
