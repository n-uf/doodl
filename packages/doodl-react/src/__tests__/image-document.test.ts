/**
 * Saving and loading with the space: the envelope, the lenient reader, the
 * uniform rescale and the aspect report.
 */

import type { Point, ShapeStyle } from "@n-uf/doodl";
import { createEllipse, createLine, createPolygon, createRect, createText, type TextShape } from "@n-uf/doodl/shapes";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AnnotationShape as DrawShape } from "../annotation-document";
import {
  readImageDocument,
  rescaleShapes,
  toImageDocument,
  type ImageDocumentLayout,
} from "../image-document";

// a 1200 x 800 picture in the relative space
const layout: ImageDocumentLayout = {
  space: { width: 1000, height: 666.6666 },
  natural: { width: 1200, height: 800 },
};

const createRectShape = (x: number, y: number, width: number, height: number, style?: ShapeStyle) => createRect({ x, y, width, height, style });
const createEllipseShape = (cx: number, cy: number, rx: number, ry: number) => createEllipse({ cx, cy, rx, ry });
const createPolygonShape = (points: Point[]) => createPolygon({ points });
const createTextShape = (text: string, x: number, y: number, fields: Pick<TextShape, "fontSize" | "maxWidth" | "box">) =>
  createText({ text, x, y, fontFamily: "serif", ...fields });

const rect = (): DrawShape =>
  createRect({ id: "r1", x: 100, y: 50, width: 250, height: 100, style: { fill: "none", stroke: "#ff0000", strokeWidth: 2 } });

afterEach(() => vi.restoreAllMocks());

describe("toImageDocument", () => {
  it("writes the doodl.state envelope with the space recorded", () => {
    const doc = JSON.parse(toImageDocument([rect()], layout));
    expect(doc.format).toBe("doodl.state");
    expect(doc.version).toBe(2);
    expect(doc.metadata.space).toEqual({
      kind: "image",
      width: 1000,
      height: 666.67,
      natural: { width: 1200, height: 800 },
    });
    expect(doc.pages).toHaveLength(1);
    expect(doc.pages[0].size).toEqual({ width: 1000, height: 666.67 });
    expect(doc.pages[0].shapes).toMatchObject([{ id: "r1", x: 100 }]);
  });

  it("leaves out what is not to be saved, a search hit for instance", () => {
    const hit = createRect({ x: 0, y: 0, width: 1, height: 1, behavior: "backdrop" });
    expect(readImageDocument(toImageDocument([hit, rect()], layout)).shapes).toEqual([rect()]);
  });

  it("leaves the natural size out when it is not known", () => {
    const doc = JSON.parse(toImageDocument([], { space: { width: 1000, height: 750 } }));
    expect(doc.metadata.space).toEqual({ kind: "image", width: 1000, height: 750 });
  });

  it("takes onLayout's layout as it is", () => {
    const fromLayout = {
      scale: 0.5,
      width: 500,
      height: 333,
      space: { width: 1000, height: 666.67 },
      natural: { width: 1200, height: 800 },
      aspectMismatch: false,
    };
    expect(JSON.parse(toImageDocument([], fromLayout)).metadata.space.natural).toEqual({
      width: 1200,
      height: 800,
    });
  });
});

describe("readImageDocument", () => {
  it("reads a file of 26.x: its space, and its shapes as they are now", () => {
    const old = {
      format: "doodl.state",
      version: 1,
      shapeVersion: 1,
      space: { kind: "image", width: 500, height: 333.33 },
      shapes: [{ ...rect(), rotation: 90 }],
    };
    const read = readImageDocument(JSON.stringify(old), { width: 1000, height: 666.67 });
    expect(read).toMatchObject({ rescaled: true, aspectMismatch: false, space: { width: 500 } });
    expect(read.shapes).toMatchObject([{ id: "r1", x: 200, width: 500, rotation: Math.PI / 2 }]);
  });

  it("round-trips the shapes and the space", () => {
    const shapes = [rect(), createEllipseShape(600, 400, 100, 50) as DrawShape];
    const read = readImageDocument(toImageDocument(shapes, layout));
    expect(read.shapes).toEqual(shapes);
    expect(read.space).toEqual({
      kind: "image",
      width: 1000,
      height: 666.67,
      natural: { width: 1200, height: 800 },
    });
    expect(read.rescaled).toBe(false);
    expect(read.aspectMismatch).toBe(false);
  });

  it("takes a parsed object as well as the text", () => {
    const parsed = JSON.parse(toImageDocument([rect()], layout));
    expect(readImageDocument(parsed).shapes).toEqual([rect()]);
  });

  it("rescales to the target space by one factor on both axes, strokes included", () => {
    const read = readImageDocument(toImageDocument([rect()], layout), { width: 1200, height: 800 });
    expect(read.rescaled).toBe(true);
    expect(read.aspectMismatch).toBe(false);
    const r = read.shapes[0] as unknown as Record<string, unknown> & { style: { strokeWidth: number } };
    expect(r).toMatchObject({ x: 120, y: 60, width: 300, height: 120 });
    expect(r.style.strokeWidth).toBe(2.4);
  });

  it("relative to pixels and back stays within 0.01", () => {
    const shapes = [
      createRectShape(103.37, 51.91, 250.53, 99.77) as DrawShape,
      createPolygonShape([
        { x: 10.11, y: 20.22 },
        { x: 333.33, y: 100.1 },
        { x: 200.99, y: 400.01 },
      ]) as DrawShape,
      createEllipseShape(600.5, 400.25, 99.9, 49.95) as DrawShape,
    ];
    const toPixels = readImageDocument(toImageDocument(shapes, layout), { width: 1200, height: 800 });
    const saved = toImageDocument(toPixels.shapes, {
      space: { width: 1200, height: 800 },
      natural: { width: 1200, height: 800 },
    });
    const back = readImageDocument(saved, { width: 1000, height: 666.6666 });
    const flat = (v: unknown): number[] =>
      JSON.stringify(v)
        .match(/-?\d+(\.\d+)?/g)!
        .map(Number);
    const before = flat(shapes.map(({ style: _s, id: _i, ...rest }) => rest));
    const after = flat(back.shapes.map(({ style: _s, id: _i, ...rest }) => rest));
    expect(after).toHaveLength(before.length);
    before.forEach((value, i) => expect(Math.abs(after[i]! - value)).toBeLessThanOrEqual(0.01));
  });

  it("reports an aspect more than 1 % off, and never stretches or rewrites", () => {
    const doc = toImageDocument([rect()], layout);
    // the same width: factor 1, so the shapes are the saved ones; only the aspect differs
    const read = readImageDocument(doc, { width: 1000, height: 700 });
    expect(read.aspectMismatch).toBe(true);
    expect(read.rescaled).toBe(false);
    expect(read.shapes).toEqual([rect()]);
    // at another width: one factor by width, the height is not used to stretch
    const wider = readImageDocument(doc, { width: 2000, height: 1400 });
    expect(wider.aspectMismatch).toBe(true);
    expect((wider.shapes[0] as unknown as { x: number; width: number; height: number })).toMatchObject({
      x: 200,
      width: 500,
      height: 200,
    });
    // 0.2 % is not a mismatch
    expect(readImageDocument(doc, { width: 1000, height: 668 }).aspectMismatch).toBe(false);
  });

  it("keeps a screenSpaceStroke stroke width and the text offsets when rescaling", () => {
    const stroked = createRectShape(10, 10, 20, 20, {
      fill: "none",
      stroke: "#000",
      strokeWidth: 3,
      screenSpaceStroke: true,
    }) as DrawShape;
    const text = createTextShape("hello", 100, 200, { fontSize: 20, maxWidth: 300 }) as DrawShape;
    const out = rescaleShapes([stroked, text], { width: 1000, height: 750 }, { width: 500, height: 375 });
    expect((out[0] as unknown as { style: { strokeWidth: number } }).style.strokeWidth).toBe(3);
    expect(out[0]).toMatchObject({ x: 5, y: 5, width: 10, height: 10 });
    expect(out[1]).toMatchObject({ x: 50, y: 100, fontSize: 10, maxWidth: 150, text: "hello" });
  });

  it("leaves a shadow and a glow alone (CSS pixels), and scales an outline's width", () => {
    const styled = createRectShape(10, 10, 20, 20, {
      fill: "none",
      stroke: "#000",
      strokeWidth: 4,
      shadow: { color: "#000", blur: 8, offsetX: 3, offsetY: 3 },
      outline: { stroke: "#f00", strokeWidth: 6, offset: 4, glow: { color: "#ff0", blur: 10 } },
    }) as DrawShape;
    const [out] = rescaleShapes([styled], { width: 1000, height: 750 }, { width: 500, height: 375 });
    const style = (out as unknown as { style: Record<string, Record<string, unknown> | number> }).style;
    expect(style.strokeWidth).toBe(2);
    expect(style.shadow).toEqual({ color: "#000", blur: 8, offsetX: 3, offsetY: 3 });
    expect(style.outline).toMatchObject({ strokeWidth: 3, offset: 2, glow: { color: "#ff0", blur: 10 } });
  });

  it("a file with no space is read as it is, for the current space", () => {
    const read = readImageDocument(JSON.stringify({ shapes: [rect()] }), { width: 1200, height: 800 });
    expect(read.space).toBeNull();
    expect(read.shapes).toEqual([rect()]);
    expect(read.rescaled).toBe(false);
    expect(read.aspectMismatch).toBe(false);
  });

  it("an unknown space kind loads as the current space, with a warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const doc = JSON.stringify({
      format: "doodl.state",
      version: 1,
      shapes: [rect()],
      space: { kind: "pdf-page", width: 595, height: 842 },
    });
    const read = readImageDocument(doc, { width: 1000, height: 666.67 });
    expect(read.space).toBeNull();
    expect(read.shapes).toEqual([rect()]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toMatch(/pdf-page/);
  });

  it("an invalid shape is left out and the rest is read", () => {
    const doc = JSON.parse(toImageDocument([rect()], layout));
    doc.pages[0].shapes.push({ id: "bad", type: "rect", x: "nope" });
    expect(readImageDocument(doc).shapes).toHaveLength(1);
  });

  it("a document from a newer doodl is refused", () => {
    const doc = JSON.parse(toImageDocument([rect()], layout));
    doc.version = 99;
    expect(() => readImageDocument(doc)).toThrow();
  });
});

describe("rescaleShapes", () => {
  it("returns the same array for the same width", () => {
    const shapes = [rect()];
    expect(rescaleShapes(shapes, { width: 1000, height: 750 }, { width: 1000, height: 700 })).toBe(shapes);
  });

  it("scales polygon points and ellipse radii, and leaves rotation alone", () => {
    const poly = createPolygonShape([
      { x: 100, y: 100 },
      { x: 300, y: 100 },
      { x: 200, y: 300 },
    ]) as DrawShape;
    const ellipse = { ...createEllipseShape(600, 400, 100, 50), rotation: 30 } as DrawShape;
    const [p, e] = rescaleShapes([poly, ellipse], { width: 1000, height: 750 }, { width: 1200, height: 900 });
    expect((p as unknown as { points: unknown }).points).toEqual([
      { x: 120, y: 120 },
      { x: 360, y: 120 },
      { x: 240, y: 360 },
    ]);
    expect(e).toMatchObject({ cx: 720, cy: 480, rx: 120, ry: 60, rotation: 30 });
  });

  it("scales a line's points and the box behind a text", () => {
    const line = createLine({ start: { x: 10, y: 20 }, end: { x: 30, y: 40 }, control: { x: 50, y: 60 } });
    const text = createTextShape("hi", 0, 0, { fontSize: 10, box: { fill: "#fff", padding: 4, cornerRadius: 2, strokeWidth: 1 } });
    const [l, t] = rescaleShapes<DrawShape>([line, text], { width: 100, height: 100 }, { width: 200, height: 200 });
    expect(l).toMatchObject({ start: { x: 20, y: 40 }, end: { x: 60, y: 80 }, control: { x: 100, y: 120 } });
    expect(t).toMatchObject({ fontSize: 20, box: { fill: "#fff", padding: 8, cornerRadius: 4, strokeWidth: 2 } });
  });

  it("refuses a size with no width", () => {
    expect(() => rescaleShapes([], { width: 0, height: 1 }, { width: 1, height: 1 })).toThrow();
  });
});
