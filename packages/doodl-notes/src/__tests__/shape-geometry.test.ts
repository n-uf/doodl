import { createEllipse, createFreehand, createLine, createRect } from "@n-uf/doodl/shapes";
import type { EllipseShape, FreehandShape, RectShape } from "@n-uf/doodl/shapes";
import { describe, expect, it } from "vitest";
import { atLeast, clampShape, marksExtent, placeShape, shapesBox, strokePad } from "../shape-geometry";

const rectOf = (x: number, y: number, width: number, height: number, style = {}): RectShape => createRect({ x, y, width, height, style });
const ovalOf = (cx: number, cy: number, rx: number, ry: number): EllipseShape => createEllipse({ cx, cy, rx, ry });
const penOf = (points: { x: number; y: number }[]): FreehandShape => createFreehand({ points, closed: false });

describe("placeShape", () => {
  it("moves a rect, an ellipse and a path by (dx, dy), and scales their size and stroke with the scale", () => {
    const rect = rectOf(10, 20, 30, 40, { fill: "none", stroke: "#e5484d", strokeWidth: 3, strokeOpacity: 1, blendMode: "normal" });
    expect(placeShape(rect, 1, 100, 200)).toMatchObject({ x: 110, y: 220, width: 30, height: 40, style: { strokeWidth: 3 } });
    expect(placeShape(rect, 2, 5, 5)).toMatchObject({ x: 25, y: 45, width: 60, height: 80, style: { strokeWidth: 6 } });
    expect(placeShape(ovalOf(50, 60, 10, 20), 0.5, 10, 10)).toMatchObject({ cx: 35, cy: 40, rx: 5, ry: 10 });
    const path = penOf([{ x: 0, y: 0 }, { x: 10, y: 20 }]);
    expect((placeShape(path, 2, 1, 1) as FreehandShape).points).toEqual([{ x: 1, y: 1 }, { x: 21, y: 41 }]);
  });

  it("moves and scales a line with its bend", () => {
    const line = createLine({ start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, control: { x: 5, y: 5 } });
    expect(placeShape(line, 2, 1, 2)).toMatchObject({ start: { x: 1, y: 2 }, end: { x: 21, y: 2 }, control: { x: 11, y: 12 } });
  });

  it("does not change the shape it is given", () => {
    const rect = rectOf(10, 20, 30, 40);
    const copy = JSON.stringify(rect);
    placeShape(rect, 2, 7, 7);
    expect(JSON.stringify(rect)).toBe(copy);
  });
});

describe("clampShape", () => {
  it("leaves a shape inside the canvas alone, to the last digit", () => {
    const rect = rectOf(10.1, 20.3, 30.7, 40.9);
    expect(clampShape(rect, 400, 300)).toBe(rect);
  });

  it("clamps a rect that runs past the edges", () => {
    const rect = rectOf(-20, 250, 500, 200);
    const out = clampShape(rect, 400, 300) as RectShape;
    expect(out).toMatchObject({ x: 0, y: 250, width: 400, height: 50 });
    expect(out.id).toBe(rect.id);
  });

  it("clamps an ellipse by its box", () => {
    const out = clampShape(ovalOf(390, 150, 50, 30), 400, 300) as EllipseShape;
    expect(out.cx - out.rx).toBe(340);
    expect(out.cx + out.rx).toBe(400);
    expect(out.cy).toBe(150);
    expect(out.ry).toBe(30);
  });

  it("clamps every point of a path, and the ends of a line", () => {
    const path = penOf([
      { x: -5, y: 10 },
      { x: 200, y: 400 },
      { x: 900, y: 50 },
    ]);
    expect((clampShape(path, 400, 300) as FreehandShape).points).toEqual([
      { x: 0, y: 10 },
      { x: 200, y: 300 },
      { x: 400, y: 50 },
    ]);
    expect(clampShape(createLine({ start: { x: -5, y: 10 }, end: { x: 90, y: 10 } }), 400, 300)).toMatchObject({ start: { x: 0, y: 10 }, end: { x: 90, y: 10 } });
  });

  it("keeps a turned rect whole while a part of it is inside", () => {
    const turned = createRect({ x: 380, y: 100, width: 60, height: 20, rotation: Math.PI / 4 });
    expect(clampShape(turned, 400, 300)).toBe(turned);
    expect(clampShape({ ...turned, x: 600 }, 400, 300)).toBeNull();
  });

  it("drops a mark drawn entirely outside the canvas", () => {
    expect(clampShape(rectOf(500, 10, 40, 40), 400, 300)).toBeNull();
    expect(clampShape(ovalOf(-100, -100, 10, 10), 400, 300)).toBeNull();
    expect(clampShape(penOf([{ x: 600, y: 600 }, { x: 700, y: 650 }]), 400, 300)).toBeNull();
    expect(clampShape(createLine({ start: { x: 600, y: 600 }, end: { x: 700, y: 650 } }), 400, 300)).toBeNull();
  });
});

describe("shapesBox, strokePad, marksExtent, atLeast", () => {
  it("boxes all shapes", () => {
    expect(shapesBox([rectOf(10, 10, 20, 20), rectOf(50, 5, 10, 10)])).toEqual({ x: 10, y: 5, width: 50, height: 25 });
  });

  it("has no box for no shapes", () => {
    expect(shapesBox([])).toBeNull();
    expect(marksExtent([])).toBeUndefined();
  });

  it("pads by half the widest stroke", () => {
    expect(strokePad([rectOf(0, 0, 5, 5, { strokeWidth: 10 })])).toBe(7);
    expect(marksExtent([rectOf(10, 10, 20, 20, { strokeWidth: 3 })])).toEqual({ x: 6, y: 6, width: 28, height: 28 });
  });

  it("has room for the head of an arrow, which is wider than its line", () => {
    const arrow = createLine({ start: { x: 0, y: 50 }, end: { x: 100, y: 50 }, endHead: "arrow", style: { stroke: "#000", strokeWidth: 3 } });
    expect(marksExtent([arrow])!.height).toBeGreaterThan(16);
  });

  it("grows a thin box around its centre", () => {
    expect(atLeast({ x: 10, y: 20, width: 100, height: 0 }, 8)).toEqual({ x: 10, y: 16, width: 100, height: 8 });
  });
});
