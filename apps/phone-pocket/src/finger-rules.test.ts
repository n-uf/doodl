import { describe, expect, it } from "vitest";
import { flingDistance, flingTime, panAxes, pansAt, releaseSpeed, scrollerFor, type Layer } from "./finger-rules";

const still = { at: 0, min: 0, max: 0 };
const box = (target: string, more: Partial<Layer<string>> = {}): Layer<string> => ({
  target,
  touchAction: "auto",
  scrolls: { x: false, y: false },
  range: { x: still, y: still },
  contains: { x: false, y: false },
  ...more,
});
/** Scrolls down to 100, and is at `at` now. */
const list = (target: string, at: number, more: Partial<Layer<string>> = {}) =>
  box(target, { scrolls: { x: false, y: true }, range: { x: still, y: { at, min: 0, max: 100 } }, ...more });
const ALL = { up: true, down: true, left: true, right: true };
const NONE = { up: false, down: false, left: false, right: false };

describe("what a press may scroll", () => {
  it("is everything, less what the pressed element or one around it keeps", () => {
    expect(pansAt([box("p"), box("page")])).toEqual(ALL);
    expect(pansAt([box("button", { touchAction: "manipulation" })])).toEqual(ALL);
    expect(pansAt([box("canvas", { touchAction: "none" }), box("page")])).toEqual(NONE);
    expect(pansAt([box("p"), box("card", { touchAction: "none" })])).toEqual(NONE);
    expect(pansAt([box("canvas", { touchAction: "pan-x pan-y pinch-zoom" })])).toEqual(ALL);
    expect(pansAt([box("a", { touchAction: "pan-y" }), box("b", { touchAction: "pan-x" })])).toEqual(NONE);
    expect(pansAt([box("a", { touchAction: "pan-down" })])).toEqual({ ...NONE, down: true });
  });

  it("counts up to the nearest scroller, that one too, and no further", () => {
    expect(pansAt([box("row"), list("list", 0), box("panel", { touchAction: "none" })])).toEqual(ALL);
    expect(pansAt([box("row"), list("list", 0, { touchAction: "none" })])).toEqual(NONE);
  });

  it("does not ask an inline box", () => {
    expect(pansAt([box("span", { touchAction: "none", exempt: true }), box("p")])).toEqual(ALL);
  });
});

describe("a drag", () => {
  it("scrolls along its main axis, and along both when it is slantwise", () => {
    expect(panAxes(1, -20, ALL)).toEqual(["y"]);
    expect(panAxes(-20, 3, ALL)).toEqual(["x"]);
    expect(panAxes(12, -20, ALL)).toEqual(["y", "x"]);
  });

  it("is the page's own where its main way may not scroll", () => {
    expect(panAxes(0, -20, NONE)).toEqual([]);
    const upAndDown = { ...NONE, up: true, down: true };
    expect(panAxes(20, 4, upAndDown)).toEqual([]);
    expect(panAxes(12, -20, upAndDown)).toEqual(["y"]);
    // pan-down: what is further down comes with the finger moving up, not down
    expect(panAxes(0, -20, { ...NONE, down: true })).toEqual(["y"]);
    expect(panAxes(0, 20, { ...NONE, down: true })).toEqual([]);
  });
});

describe("what a drag scrolls", () => {
  const page = list("page", 40);
  it("is the nearest scroller that can move that way", () => {
    expect(scrollerFor([box("row"), list("list", 0), page], "y", 1)?.target).toBe("list");
    // a list without anything to scroll, or one that scrolls the other way
    expect(scrollerFor([box("row", { scrolls: { x: false, y: true } }), page], "y", 1)?.target).toBe("page");
    expect(scrollerFor([box("chips", { scrolls: { x: true, y: false }, range: { x: { at: 0, min: 0, max: 50 }, y: still } }), page], "y", 1)?.target).toBe("page");
  });

  it("hands on to the next one outward at its end, each way", () => {
    expect(scrollerFor([list("list", 100), page], "y", 1)?.target).toBe("page");
    expect(scrollerFor([list("list", 100), page], "y", -1)?.target).toBe("list");
    expect(scrollerFor([list("list", 0), page], "y", -1)?.target).toBe("page");
    expect(scrollerFor([list("inner", 100), list("outer", 100), page], "y", 1)?.target).toBe("page");
  });

  it("stays with one that contains it, and is nothing at the end of the page", () => {
    expect(scrollerFor([list("text", 100, { contains: { x: true, y: true } }), page], "y", 1)).toBeNull();
    expect(scrollerFor([list("text", 50, { contains: { x: true, y: true } }), page], "y", 1)?.target).toBe("text");
    expect(scrollerFor([list("page", 100)], "y", 1)).toBeNull();
  });

  it("knows a page that scrolls from right to left", () => {
    const rtl = box("row", { scrolls: { x: true, y: false }, range: { x: { at: 0, min: -80, max: 0 }, y: still } });
    expect(scrollerFor([rtl], "x", 1)).toBeNull();
    expect(scrollerFor([rtl], "x", -1)?.target).toBe("row");
  });
});

describe("a fling", () => {
  const moves = (pxPerMs: number, ms = 200) => Array.from({ length: ms / 10 + 1 }, (_, i) => ({ t: i * 10, x: 0, y: -pxPerMs * i * 10 }));

  it("begins at the finger's speed of the last moments", () => {
    expect(releaseSpeed(moves(1), 205).y).toBeCloseTo(-1);
    expect(releaseSpeed(moves(1), 205).x).toBe(0);
    // slow at first, fast at the end
    expect(releaseSpeed([{ t: 0, x: 0, y: 0 }, { t: 400, x: 0, y: -10 }, { t: 450, x: 0, y: -110 }], 455).y).toBeCloseTo(-2);
    expect(releaseSpeed(moves(50), 205).y).toBe(-4);
  });

  it("is none after a finger that rested, a slow one, or a single moment", () => {
    expect(releaseSpeed(moves(1), 300)).toEqual({ x: 0, y: 0 });
    expect(releaseSpeed(moves(0.05), 205)).toEqual({ x: 0, y: 0 });
    expect(releaseSpeed([{ t: 0, x: 0, y: 0 }], 1)).toEqual({ x: 0, y: 0 });
    expect(releaseSpeed([], 1)).toEqual({ x: 0, y: 0 });
    expect(flingTime(0)).toBe(0);
  });

  it("goes on at the same speed, slows down all the way, and stops", () => {
    const v = 1.5;
    expect(flingDistance(v, 1)).toBeCloseTo(v, 1);
    const lasts = flingTime(v);
    const steps = Array.from({ length: 20 }, (_, i) => flingDistance(v, ((i + 1) * lasts) / 20) - flingDistance(v, (i * lasts) / 20));
    for (let i = 1; i < steps.length; i++) expect(steps[i]!).toBeLessThan(steps[i - 1]!);
    expect(steps.at(-1)!).toBeGreaterThan(0);
    // the last frame moves less than a pixel
    expect(flingDistance(v, lasts) - flingDistance(v, lasts - 16)).toBeLessThan(1);
    expect(flingDistance(-v, lasts)).toBeCloseTo(-flingDistance(v, lasts));
    expect(flingTime(-v)).toBe(lasts);
  });
});
