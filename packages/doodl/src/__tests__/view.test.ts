// @vitest-environment jsdom
/**
 * The View: one object for scale, logical size, DPR cap, `minStrokePx` and the
 * CSS-px hit tolerance, read by the instance and the drivers.
 */

import { afterEach, describe, expect, test } from "vitest";
import { DEFAULT_HIT_TOLERANCE } from "../config";
import {
  createView,
  effectiveDpr,
  hitToleranceUnits,
  toMaxDpr,
  toMinStrokePx,
} from "../view";

function setDpr(value: number): void {
  Object.defineProperty(window, "devicePixelRatio", {
    value,
    configurable: true,
  });
}

afterEach(() => setDpr(1));

describe("createView", () => {
  test("defaults: scale 1, no size yet, no cap, no floor, the default hit tolerance", () => {
    const view = createView();
    expect(view.scale).toBe(1);
    expect(view.width).toBeNaN();
    expect(view.height).toBeNaN();
    expect(view.maxDpr).toBe(Number.POSITIVE_INFINITY);
    expect(view.minStrokePx).toBe(0);
    expect(view.hitTolerancePx).toBe(DEFAULT_HIT_TOLERANCE);
  });

  test("takes the given values", () => {
    const view = createView({
      scale: 2,
      width: 300,
      height: 200,
      maxDevicePixelRatio: 1.5,
      minStrokePx: 1,
    });
    expect(view).toMatchObject({
      scale: 2,
      width: 300,
      height: 200,
      maxDpr: 1.5,
      minStrokePx: 1,
    });
  });

  test("a DPR cap that is not a positive finite number is no cap", () => {
    for (const bad of [0, -2, NaN, Infinity, undefined]) {
      expect(createView({ maxDevicePixelRatio: bad }).maxDpr).toBe(
        Number.POSITIVE_INFINITY
      );
    }
  });

  test("each view is its own object", () => {
    const a = createView();
    const b = createView();
    a.scale = 3;
    expect(b.scale).toBe(1);
  });
});

describe("normalizers", () => {
  test("toMaxDpr keeps a positive finite ratio, anything else is no cap", () => {
    expect(toMaxDpr(2)).toBe(2);
    expect(toMaxDpr(0.5)).toBe(0.5);
    expect(toMaxDpr(0)).toBe(Number.POSITIVE_INFINITY);
    expect(toMaxDpr(undefined)).toBe(Number.POSITIVE_INFINITY);
  });

  test("toMinStrokePx keeps a positive finite width, anything else is no floor", () => {
    expect(toMinStrokePx(1.5)).toBe(1.5);
    for (const bad of [0, -1, NaN, Infinity, undefined]) {
      expect(toMinStrokePx(bad)).toBe(0);
    }
  });
});

describe("effectiveDpr", () => {
  test("is the display's ratio when there is no cap", () => {
    setDpr(3);
    expect(effectiveDpr(createView())).toBe(3);
  });

  test("is capped by the view, and follows a change of the cap", () => {
    setDpr(3);
    const view = createView({ maxDevicePixelRatio: 2 });
    expect(effectiveDpr(view)).toBe(2);
    view.maxDpr = toMaxDpr(undefined);
    expect(effectiveDpr(view)).toBe(3);
  });

  test("a cap above the display's ratio changes nothing", () => {
    setDpr(1.25);
    expect(effectiveDpr(createView({ maxDevicePixelRatio: 4 }))).toBe(1.25);
  });
});

describe("hitToleranceUnits", () => {
  test("is the CSS px tolerance divided by the scale, read live", () => {
    const view = createView();
    expect(hitToleranceUnits(view)).toBe(DEFAULT_HIT_TOLERANCE);
    view.scale = 2;
    expect(hitToleranceUnits(view)).toBe(DEFAULT_HIT_TOLERANCE / 2);
  });

  test("a scale that cannot be divided by reads as 1", () => {
    const view = createView({ scale: 0 });
    expect(hitToleranceUnits(view)).toBe(DEFAULT_HIT_TOLERANCE);
  });
});
