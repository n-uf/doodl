import { createEllipseShape, createFreehandShape, createPolygonShape, createRectShape } from "@n-uf/doodl";
import type { EllipseShape, FreehandShape, RectShape } from "@n-uf/doodl";
import { describe, expect, it } from "vitest";
import { atLeast, clampShape, placeShape, shapesBox, strokePad } from "../shape-geometry";

describe("placeShape", () => {
  it("moves a rect, an ellipse and a path by (dx, dy), and scales their size and stroke with the scale", () => {
    const rect = createRectShape(10, 20, 30, 40, { fill: "none", stroke: "#e5484d", strokeWidth: 3, strokeOpacity: 1, blendMode: "normal" });
    expect(placeShape(rect, 1, 100, 200)).toMatchObject({ x: 110, y: 220, width: 30, height: 40, style: { strokeWidth: 3 } });
    expect(placeShape(rect, 2, 5, 5)).toMatchObject({ x: 25, y: 45, width: 60, height: 80, style: { strokeWidth: 6 } });
    const ellipse = createEllipseShape(50, 60, 10, 20);
    expect(placeShape(ellipse, 0.5, 10, 10)).toMatchObject({ cx: 35, cy: 40, rx: 5, ry: 10 });
    const path = createFreehandShape([{ x: 0, y: 0 }, { x: 10, y: 20 }]);
    expect((placeShape(path, 2, 1, 1) as FreehandShape).points).toEqual([{ x: 1, y: 1 }, { x: 21, y: 41 }]);
  });

  it("does not change the shape it is given", () => {
    const rect = createRectShape(10, 20, 30, 40);
    const copy = JSON.stringify(rect);
    placeShape(rect, 2, 7, 7);
    expect(JSON.stringify(rect)).toBe(copy);
  });
});

describe("clampShape", () => {
  it("leaves a shape inside the canvas alone", () => {
    const rect = createRectShape(10, 20, 30, 40);
    expect(clampShape(rect, 400, 300)).toEqual(rect);
  });

  it("clamps a rect that runs past the edges", () => {
    const rect = createRectShape(-20, 250, 500, 200);
    const out = clampShape(rect, 400, 300) as RectShape;
    expect(out).toMatchObject({ x: 0, y: 250, width: 400, height: 50 });
    expect(out.id).toBe(rect.id);
  });

  it("clamps an ellipse by its box", () => {
    const ellipse = createEllipseShape(390, 150, 50, 30);
    const out = clampShape(ellipse, 400, 300) as EllipseShape;
    expect(out.cx - out.rx).toBe(340);
    expect(out.cx + out.rx).toBe(400);
    expect(out.cy).toBe(150);
    expect(out.ry).toBe(30);
  });

  it("clamps every point of a path", () => {
    const path = createFreehandShape([
      { x: -5, y: 10 },
      { x: 200, y: 400 },
      { x: 900, y: 50 },
    ]);
    const out = clampShape(path, 400, 300) as FreehandShape;
    expect(out.points).toEqual([
      { x: 0, y: 10 },
      { x: 200, y: 300 },
      { x: 400, y: 50 },
    ]);
  });

  it("drops a mark drawn entirely outside the canvas", () => {
    expect(clampShape(createRectShape(500, 10, 40, 40), 400, 300)).toBeNull();
    expect(clampShape(createEllipseShape(-100, -100, 10, 10), 400, 300)).toBeNull();
    expect(clampShape(createPolygonShape([{ x: 600, y: 600 }, { x: 700, y: 650 }]), 400, 300)).toBeNull();
  });
});

describe("shapesBox, strokePad, atLeast", () => {
  it("boxes all shapes", () => {
    const box = shapesBox([createRectShape(10, 10, 20, 20), createRectShape(50, 5, 10, 10)]);
    expect(box).toEqual({ x: 10, y: 5, width: 50, height: 25 });
  });

  it("has no box for no shapes", () => {
    expect(shapesBox([])).toBeNull();
  });

  it("pads by half the widest stroke", () => {
    const thick = createRectShape(0, 0, 5, 5, { strokeWidth: 10 });
    expect(strokePad([thick])).toBe(7);
  });

  it("grows a thin box around its centre", () => {
    expect(atLeast({ x: 10, y: 20, width: 100, height: 0 }, 8)).toEqual({ x: 10, y: 16, width: 100, height: 8 });
  });
});
