import { createEllipseShape, createFreehandShape, createPolygonShape, createRectShape } from "@n-uf/doodl";
import type { EllipseShape, FreehandShape, RectShape } from "@n-uf/doodl";
import { describe, expect, it } from "vitest";
import { atLeast, clampShape, shapesBox, strokePad } from "../shape-geometry";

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
