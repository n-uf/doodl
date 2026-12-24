/**
 * `toBoxes` against hand-computed values for a 1200 x 800 image shown in the
 * relative space (1000 x 666.67 units, the image's exact height being
 * 1000 x 800 / 1200 = 666.6667): one factor, k = 1200 / 1000 = 1.2, on both axes.
 */

import type { BaseShape } from "@n-uf/doodl";
import { describe, expect, it } from "vitest";
import { toBoxes, type BoxesLayout } from "../image-boxes";
import type { ImageSpace } from "../image-document";

const layout: BoxesLayout = {
  space: { width: 1000, height: 666.67 },
  natural: { width: 1200, height: 800 },
};

const shape = (s: Record<string, unknown>): BaseShape => s as unknown as BaseShape;

// space units: x 100..350, y 50..150 -> pixels 120..420, 60..180
const rect = shape({ id: "r1", type: "rect", x: 100, y: 50, width: 250, height: 100 });
// a 200 x 100 rect rotated 90 degrees about its centre (500, 350)
const rotated = shape({
  id: "r2",
  type: "rect",
  x: 400,
  y: 300,
  width: 200,
  height: 100,
  rotation: Math.PI / 2,
});
const circle = shape({ id: "e1", type: "ellipse", cx: 600, cy: 400, rx: 100, ry: 100 });
const tilted = shape({
  id: "e2",
  type: "ellipse",
  cx: 600,
  cy: 400,
  rx: 100,
  ry: 50,
  rotation: Math.PI / 2,
});
const triangle = shape({
  id: "p1",
  type: "polygon",
  points: [
    { x: 100, y: 100 },
    { x: 300, y: 100 },
    { x: 200, y: 300 },
  ],
});
const closedPath = shape({
  id: "f1",
  type: "freehand",
  closed: true,
  points: [
    { x: 100, y: 100 },
    { x: 300, y: 100 },
    { x: 200, y: 300 },
  ],
});
// an open path along (100,100) (300,100) (300,200) with a 10-unit stroke: bounds 95..305 x 95..205
const openPath = (extraStyle: Record<string, unknown> = {}): BaseShape =>
  shape({
    id: "o1",
    type: "freehand",
    closed: false,
    points: [
      { x: 100, y: 100 },
      { x: 300, y: 100 },
      { x: 300, y: 200 },
    ],
    style: { strokeWidth: 10, ...extraStyle },
  });

describe("toBoxes: COCO", () => {
  it("a rect is its pixel bbox (0-indexed, no offset), its corners and its area", () => {
    const { boxes, skipped } = toBoxes([rect], layout, { format: "coco" });
    expect(skipped).toEqual([]);
    expect(boxes).toEqual([
      {
        id: "r1",
        type: "rect",
        bbox: [120, 60, 300, 120],
        segmentation: [[120, 60, 420, 60, 420, 180, 120, 180]],
        area: 36000,
        iscrowd: 0,
      },
    ]);
  });

  it("a rotated rect is the bounds and the corners of its rotated outline", () => {
    const [box] = toBoxes([rotated], layout, { format: "coco" }).boxes;
    expect(box!.bbox).toEqual([540, 300, 120, 240]);
    expect(box!.segmentation).toEqual([[660, 300, 660, 540, 540, 540, 540, 300]]);
    expect(box!.area).toBe(28800);
  });

  it("an ellipse is its exact bounds and a 32-point polygon", () => {
    const [box] = toBoxes([circle], layout, { format: "coco" }).boxes;
    expect(box!.bbox).toEqual([600, 360, 240, 240]);
    const polygon = box!.segmentation![0]!;
    expect(polygon).toHaveLength(64); // 32 points
    expect(polygon.slice(0, 2)).toEqual([840, 480]); // angle 0: (700, 400) units
    expect(polygon.slice(16, 18)).toEqual([720, 600]); // a quarter turn: (600, 500)
    expect(box!.area).toBeCloseTo(16 * 1e4 * Math.sin(Math.PI / 16) * 1.44, 1);
  });

  it("ellipseSegments sets the polygon's point count", () => {
    const [box] = toBoxes([circle], layout, { format: "coco", ellipseSegments: 8 }).boxes;
    expect(box!.segmentation![0]).toHaveLength(16);
  });

  it("a rotated ellipse's bbox is exact, not the polygon's", () => {
    const [box] = toBoxes([tilted], layout, { format: "coco" }).boxes;
    expect(box!.bbox).toEqual([660, 360, 120, 240]);
  });

  it("a polygon and a closed freehand map to the same segmentation", () => {
    const { boxes } = toBoxes([triangle, closedPath], layout, { format: "coco" });
    for (const box of boxes) {
      expect(box.bbox).toEqual([120, 120, 240, 240]);
      expect(box.segmentation).toEqual([[120, 120, 360, 120, 240, 360]]);
      expect(box.area).toBe(28800);
    }
  });

  it("segmentation: false leaves it out", () => {
    const [box] = toBoxes([rect], layout, { format: "coco", segmentation: false }).boxes;
    expect("segmentation" in box!).toBe(false);
  });
});

describe("toBoxes: Pascal VOC", () => {
  it("is 1-based and inclusive: +1 on the minima only", () => {
    const [box] = toBoxes([rect], layout, { format: "voc" }).boxes;
    expect(box).toEqual({ id: "r1", type: "rect", xmin: 121, ymin: 61, xmax: 420, ymax: 180 });
  });

  it("vocOneBased: false writes the values without the +1", () => {
    const [box] = toBoxes([rect], layout, { format: "voc", vocOneBased: false }).boxes;
    expect(box).toMatchObject({ xmin: 120, ymin: 60, xmax: 420, ymax: 180 });
  });

  it("rounds to whole pixels", () => {
    const tiny = shape({ id: "tiny", type: "rect", x: 0.4, y: 0.4, width: 0.4, height: 0.4 });
    // 0.48 px rounds to 0 (+1 = 1); 0.96 px rounds to 1
    expect(toBoxes([tiny], layout, { format: "voc" }).boxes[0]).toMatchObject({
      xmin: 1,
      ymin: 1,
      xmax: 1,
      ymax: 1,
    });
    expect(toBoxes([tiny], layout, { format: "voc", vocOneBased: false }).boxes[0]).toMatchObject({
      xmin: 0,
      ymin: 0,
      xmax: 1,
      ymax: 1,
    });
  });
});

describe("toBoxes: YOLO", () => {
  it("is the normalised centre format, by the image's exact width and height", () => {
    const [box] = toBoxes([rect], layout, { format: "yolo" }).boxes;
    // centre (225, 100), size (250, 100): 100 / 666.6667 = 0.15 exactly
    expect(box).toEqual({ id: "r1", type: "rect", cx: 0.225, cy: 0.15, width: 0.25, height: 0.15 });
  });

  it("an explicit space of another aspect still divides by the image's exact height", () => {
    const [box] = toBoxes([rect], { space: { width: 1000, height: 700 }, natural: { width: 1200, height: 800 } }, {
      format: "yolo",
    }).boxes;
    expect(box).toMatchObject({ cy: 0.15, height: 0.15 });
  });

  it("without natural it divides by space.height, which is rounded: 0.149999", () => {
    const [box] = toBoxes([rect], { space: { width: 1000, height: 666.67 } }, { format: "yolo" }).boxes;
    expect(box).toMatchObject({ cx: 0.225, cy: 0.149999, width: 0.25, height: 0.149999 });
  });

  it("rounds to 6 decimals", () => {
    const small = shape({ id: "s", type: "rect", x: 1, y: 1, width: 1, height: 1 });
    const [box] = toBoxes([small], layout, { format: "yolo" }).boxes;
    // cy = 1.5 / 666.6667 = 0.00225 exactly; w = 0.001; h = 1 / 666.6667 = 0.0015
    expect(box).toMatchObject({ cx: 0.0015, cy: 0.00225, width: 0.001, height: 0.0015 });
    const odd = shape({ id: "n", type: "rect", x: 1, y: 1, width: 1, height: 1.0001 });
    // 1.0001 / 666.6667 = 0.00150015 -> 0.0015
    expect(toBoxes([odd], layout, { format: "yolo" }).boxes[0]!.height).toBe(0.0015);
  });
});

describe("toBoxes: percent", () => {
  it("is each axis over the image, times 100, 2 decimals", () => {
    const [box] = toBoxes([rect], layout, { format: "percent" }).boxes;
    expect(box).toEqual({ id: "r1", type: "rect", x: 10, y: 7.5, width: 25, height: 15 });
  });
});

describe("toBoxes: W3C Media Fragments and IIIF", () => {
  it("xywh=pixel: is the pixel box in whole numbers", () => {
    const [box] = toBoxes([rect], layout, { format: "w3c" }).boxes;
    expect(box!.fragment).toBe("xywh=pixel:120,60,300,120");
    expect(box!.selector).toEqual({
      type: "FragmentSelector",
      conformsTo: "http://www.w3.org/TR/media-frags/",
      value: "xywh=pixel:120,60,300,120",
    });
  });

  it("xywh=percent: is whole percents widened to cover the box", () => {
    // x 10..35 %, y 7.5..22.5 % -> 7..23
    const [box] = toBoxes([rect], layout, { format: "w3c", unit: "percent" }).boxes;
    expect(box!.fragment).toBe("xywh=percent:10,7,25,16");
  });

  it("a box that is exactly 10 % down is 10, not 9 (the exact height, not the rounded one)", () => {
    // y = 66.6667 units is 10 % of the image's height 666.6667
    const tenth = shape({ id: "t", type: "rect", x: 0, y: 200 / 3, width: 100, height: 200 / 3 });
    expect(toBoxes([tenth], layout, { format: "w3c", unit: "percent" }).boxes[0]!.fragment).toBe(
      "xywh=percent:0,10,10,10",
    );
  });

  it("pixel regions are widened to whole pixels", () => {
    const odd = shape({ id: "o", type: "rect", x: 100.3, y: 50.3, width: 100.1, height: 50.1 });
    // x 120.36 -> 120, right 240.48 -> 241; y 60.36 -> 60, bottom 120.48 -> 121
    expect(toBoxes([odd], layout, { format: "w3c" }).boxes[0]!.fragment).toBe("xywh=pixel:120,60,121,61");
  });
});

describe("toBoxes: clipped to the image", () => {
  // x 900..1100, y 600..700 in a 1000 x 666.6667 image: 100 x 66.6667 of it is inside
  const edge = shape({ id: "edge", type: "rect", x: 900, y: 600, width: 200, height: 100 });

  it("a rect past the edge is cut to the image in every format", () => {
    const coco = toBoxes([edge], layout, { format: "coco" }).boxes[0]!;
    expect(coco.bbox).toEqual([1080, 720, 120, 80]);
    expect(coco.segmentation).toEqual([[1080, 720, 1200, 720, 1200, 800, 1080, 800]]);
    expect(coco.area).toBe(9600);
    expect(toBoxes([edge], layout, { format: "voc" }).boxes[0]).toMatchObject({
      xmin: 1081,
      ymin: 721,
      xmax: 1200,
      ymax: 800,
    });
    expect(toBoxes([edge], layout, { format: "yolo" }).boxes[0]).toMatchObject({
      cx: 0.95,
      cy: 0.95,
      width: 0.1,
      height: 0.1,
    });
    expect(toBoxes([edge], layout, { format: "percent" }).boxes[0]).toMatchObject({
      x: 90,
      y: 90,
      width: 10,
      height: 10,
    });
    expect(toBoxes([edge], layout, { format: "w3c" }).boxes[0]!.fragment).toBe("xywh=pixel:1080,720,120,80");
    expect(toBoxes([edge], layout, { format: "w3c", unit: "percent" }).boxes[0]!.fragment).toBe(
      "xywh=percent:90,90,10,10",
    );
  });

  it("a rect rotated 45 degrees about the corner keeps a quarter: its clipped polygon, box and area", () => {
    // centre (0, 0), 100 x 100: a diamond with a 70.71 half-diagonal; the part inside is a triangle
    const diamond = shape({
      id: "d",
      type: "rect",
      x: -50,
      y: -50,
      width: 100,
      height: 100,
      rotation: Math.PI / 4,
    });
    const coco = toBoxes([diamond], layout, { format: "coco" }).boxes[0]!;
    expect(coco.bbox).toEqual([0, 0, 84.85, 84.85]);
    expect(coco.segmentation).toEqual([[84.85, 0, 0, 84.85, 0, 0]]);
    expect(coco.area).toBe(3600); // a quarter of 100 x 100 units, times 1.44
    expect(toBoxes([diamond], layout, { format: "voc" }).boxes[0]).toMatchObject({
      xmin: 1,
      ymin: 1,
      xmax: 85,
      ymax: 85,
    });
    expect(toBoxes([diamond], layout, { format: "yolo" }).boxes[0]).toMatchObject({
      cx: 0.035355,
      cy: 0.053033,
      width: 0.070711,
      height: 0.106066,
    });
    expect(toBoxes([diamond], layout, { format: "percent" }).boxes[0]).toMatchObject({
      x: 0,
      y: 0,
      width: 7.07,
      height: 10.61,
    });
    expect(toBoxes([diamond], layout, { format: "w3c" }).boxes[0]!.fragment).toBe("xywh=pixel:0,0,85,85");
    expect(toBoxes([diamond], layout, { format: "w3c", unit: "percent" }).boxes[0]!.fragment).toBe(
      "xywh=percent:0,0,8,11",
    );
  });

  // (-10,-10) (20,-10) (-10,20): its bounds reach 20 units in, but what is inside the image is
  // the triangle (0,0) (10,0) (0,10)
  const corner = shape({
    id: "corner",
    type: "polygon",
    points: [
      { x: -10, y: -10 },
      { x: 20, y: -10 },
      { x: -10, y: 20 },
    ],
  });

  it("a triangle across the corner has the box of what is left of it, in every format", () => {
    const coco = toBoxes([corner], layout, { format: "coco" }).boxes[0]!;
    expect(coco.bbox).toEqual([0, 0, 12, 12]);
    expect(coco.segmentation).toEqual([[12, 0, 0, 12, 0, 0]]);
    expect(coco.area).toBe(72); // 50 units squared, times 1.44
    expect(toBoxes([corner], layout, { format: "voc" }).boxes[0]).toMatchObject({
      xmin: 1,
      ymin: 1,
      xmax: 12,
      ymax: 12,
    });
    expect(toBoxes([corner], layout, { format: "yolo" }).boxes[0]).toMatchObject({
      cx: 0.005,
      cy: 0.0075,
      width: 0.01,
      height: 0.015,
    });
    expect(toBoxes([corner], layout, { format: "percent" }).boxes[0]).toMatchObject({
      x: 0,
      y: 0,
      width: 1,
      height: 1.5,
    });
    expect(toBoxes([corner], layout, { format: "w3c" }).boxes[0]!.fragment).toBe("xywh=pixel:0,0,12,12");
    expect(toBoxes([corner], layout, { format: "w3c", unit: "percent" }).boxes[0]!.fragment).toBe(
      "xywh=percent:0,0,1,2",
    );
  });

  it("a diamond whose bounds overlap the corner but which lies wholly outside is skipped in every format", () => {
    // centre (-20, -20), half-diagonal 25: the bounds reach (5, 5), the diamond does not
    const beside = shape({
      id: "beside",
      type: "polygon",
      points: [
        { x: 5, y: -20 },
        { x: -20, y: 5 },
        { x: -45, y: -20 },
        { x: -20, y: -45 },
      ],
    });
    for (const options of [
      { format: "coco" },
      { format: "voc" },
      { format: "yolo" },
      { format: "percent" },
      { format: "w3c" },
      { format: "w3c", unit: "percent" },
    ] as const) {
      const { boxes, skipped } = toBoxes([beside], layout, options);
      expect(boxes).toEqual([]);
      expect(skipped).toHaveLength(1);
      expect(skipped[0]!.reason).toMatch(/outside the image/);
    }
  });

  it("a clipped closed shape's bbox is the bounds of its segmentation, whatever the shape", () => {
    const cutCircle = shape({ id: "cut", type: "ellipse", cx: 990, cy: 300, rx: 50, ry: 50 });
    const cutPolygon = shape({
      id: "cutp",
      type: "polygon",
      points: [
        { x: 950, y: 600 },
        { x: 1100, y: 640 },
        { x: 980, y: 700 },
      ],
    });
    const diamond = shape({ id: "d", type: "rect", x: -50, y: -50, width: 100, height: 100, rotation: Math.PI / 4 });
    const shapes = [corner, diamond, cutCircle, cutPolygon, rect, tilted];
    const { boxes, skipped } = toBoxes(shapes, layout, { format: "coco" });
    expect(skipped).toEqual([]);
    expect(boxes).toHaveLength(shapes.length);
    for (const box of boxes) {
      const flat = box.segmentation![0]!;
      const xs = flat.filter((_, i) => i % 2 === 0);
      const ys = flat.filter((_, i) => i % 2 === 1);
      const [x, y, w, h] = box.bbox;
      // an ellipse that was not cut keeps its exact bounds, which its polygon may not reach: only a cut one must match
      if (box.id === "tilted" || box.id === "e2") continue;
      expect(Math.abs(Math.min(...xs) - x)).toBeLessThanOrEqual(0.011);
      expect(Math.abs(Math.min(...ys) - y)).toBeLessThanOrEqual(0.011);
      expect(Math.abs(Math.max(...xs) - (x + w))).toBeLessThanOrEqual(0.011);
      expect(Math.abs(Math.max(...ys) - (y + h))).toBeLessThanOrEqual(0.011);
    }
  });

  it("a mark wholly outside the image, or only touching its edge, is skipped in every format", () => {
    const outside = shape({ id: "out", type: "rect", x: 1100, y: 0, width: 50, height: 50 });
    const touching = shape({ id: "touch", type: "rect", x: 1000, y: 0, width: 50, height: 50 });
    const above = shape({ id: "above", type: "ellipse", cx: 500, cy: -100, rx: 50, ry: 50 });
    for (const options of [
      { format: "coco" },
      { format: "voc" },
      { format: "yolo" },
      { format: "percent" },
      { format: "w3c" },
      { format: "w3c", unit: "percent" },
    ] as const) {
      const { boxes, skipped } = toBoxes([outside, touching, above, rect], layout, options);
      expect(boxes.map((b) => b.id)).toEqual(["r1"]);
      expect(skipped.map((s) => s.id)).toEqual(["out", "touch", "above"]);
      for (const s of skipped) expect(s.reason).toMatch(/outside the image/);
    }
  });

  it("a mark with no width or no height is skipped (W3C forbids an empty region)", () => {
    const flat = shape({ id: "flat", type: "rect", x: 100, y: 100, width: 0, height: 50 });
    const { boxes, skipped } = toBoxes([flat], layout, { format: "w3c" });
    expect(boxes).toEqual([]);
    expect(skipped).toHaveLength(1);
  });
});

describe("toBoxes: an open freehand path", () => {
  it("has a box in every format (its points' bounds widened by half the stroke), no segmentation", () => {
    const coco = toBoxes([openPath()], layout, { format: "coco" });
    // bounds 95..305 x 95..205 -> pixels 114, 114, 252, 132
    expect(coco.boxes).toEqual([
      { id: "o1", type: "freehand", bbox: [114, 114, 252, 132], area: 33264, iscrowd: 0 },
    ]);
    expect(coco.skipped).toHaveLength(1);
    expect(coco.skipped[0]).toMatchObject({ id: "o1", type: "freehand" });
    expect(coco.skipped[0]!.reason).toMatch(/segmentation: an open path/);

    expect(toBoxes([openPath()], layout, { format: "voc" }).boxes[0]).toMatchObject({
      xmin: 115,
      ymin: 115,
      xmax: 366,
      ymax: 246,
    });
    expect(toBoxes([openPath()], layout, { format: "yolo" }).boxes[0]).toMatchObject({
      cx: 0.2,
      cy: 0.225,
      width: 0.21,
      height: 0.165,
    });
    expect(toBoxes([openPath()], layout, { format: "percent" }).boxes[0]).toMatchObject({
      x: 9.5,
      y: 14.25,
      width: 21,
      height: 16.5,
    });
    const w3c = toBoxes([openPath()], layout, { format: "w3c" });
    expect(w3c.boxes[0]!.fragment).toBe("xywh=pixel:114,114,252,132");
    expect(w3c.skipped).toEqual([]);
  });

  it("segmentation: false asks for none, so nothing is reported missing", () => {
    const { boxes, skipped } = toBoxes([openPath()], layout, { format: "coco", segmentation: false });
    expect(boxes).toHaveLength(1);
    expect(skipped).toEqual([]);
  });

  it("a screen-space stroke has no size in space units, so the box is not widened", () => {
    const [box] = toBoxes([openPath({ screenSpaceStroke: true })], layout, {
      format: "coco",
      segmentation: false,
    }).boxes;
    expect(box!.bbox).toEqual([120, 120, 240, 120]);
  });

  it("a line is a stroke too, and a bent one reaches as far as its curve", () => {
    const line = shape({ id: "l1", type: "line", start: { x: 100, y: 100 }, end: { x: 300, y: 200 }, style: { strokeWidth: 10 } });
    const { boxes, skipped } = toBoxes([line], layout, { format: "coco" });
    expect(boxes[0]!.bbox).toEqual([114, 114, 252, 132]);
    expect(skipped[0]!.reason).toMatch(/segmentation/);
    // the curve's highest point is half way to its control point
    const bent = shape({ id: "l2", type: "line", start: { x: 100, y: 300 }, control: { x: 200, y: 100 }, end: { x: 300, y: 300 }, style: {} });
    expect(toBoxes([bent], layout, { format: "coco" }).boxes[0]!.bbox).toEqual([120, 240, 240, 120]);
  });
});

describe("toBoxes: what has no box", () => {
  const skipSet = [
    shape({ id: "t1", type: "text", text: "hi", x: 1, y: 1, fontSize: 16 }),
    shape({ id: "h1", type: "text-markup", kind: "highlight", rects: [] }),
    shape({ id: "p2", type: "polygon", points: [{ x: 1, y: 1 }, { x: 2, y: 2 }] }),
    shape({ id: "z1", type: "spiral" }),
    shape({ id: "n1", type: "rect", x: Number.NaN, y: 0, width: 1, height: 1 }),
  ];

  it("lists each one with its id, type and reason, and drops none silently", () => {
    const { boxes, skipped } = toBoxes([rect, ...skipSet], layout, { format: "coco" });
    expect(boxes.map((b) => b.id)).toEqual(["r1"]);
    expect(skipped.map((s) => [s.id, s.type])).toEqual([
      ["t1", "text"],
      ["h1", "text-markup"],
      ["p2", "polygon"],
      ["z1", "spiral"],
      ["n1", "rect"],
    ]);
    const reason = (id: string): string => skipped.find((s) => s.id === id)!.reason;
    expect(reason("t1")).toMatch(/text has no box/);
    expect(reason("h1")).toMatch(/not a mark on an image/);
    expect(reason("p2")).toMatch(/fewer than 3 points/);
    expect(reason("z1")).toMatch(/no box for a "spiral"/);
    expect(reason("n1")).toMatch(/not finite/);
  });

  it("the same shapes are skipped in every format", () => {
    for (const format of ["coco", "voc", "yolo", "percent", "w3c"] as const) {
      expect(toBoxes(skipSet, layout, { format }).skipped).toHaveLength(skipSet.length);
    }
  });
});

describe("toBoxes: the layout and the natural size", () => {
  it("takes onLayout's layout, { space, natural }, or what readImageDocument returns as space", () => {
    const expected = toBoxes([rect], layout, { format: "coco", segmentation: false }).boxes;
    const fromOnLayout = {
      scale: 0.5,
      width: 500,
      height: 333,
      space: { width: 1000, height: 666.67 },
      natural: { width: 1200, height: 800 },
      aspectMismatch: false,
    };
    expect(toBoxes([rect], fromOnLayout, { format: "coco", segmentation: false }).boxes).toEqual(expected);
    const saved: ImageSpace = {
      kind: "image",
      width: 1000,
      height: 666.67,
      natural: { width: 1200, height: 800 },
    };
    expect(toBoxes([rect], saved, { format: "coco", segmentation: false }).boxes).toEqual(expected);
  });

  it("a pixel format without it throws a clear error", () => {
    const bare = { space: { width: 1000, height: 666.67 } };
    expect(() => toBoxes([rect], bare, { format: "coco" })).toThrow(/natural size/);
    expect(() => toBoxes([rect], bare, { format: "voc" })).toThrow(/natural size/);
    expect(() => toBoxes([rect], bare, { format: "w3c" })).toThrow(/natural size/);
    // the formats that do not need it do not throw
    expect(() => toBoxes([rect], bare, { format: "yolo" })).not.toThrow();
    expect(() => toBoxes([rect], bare, { format: "percent" })).not.toThrow();
    expect(() => toBoxes([rect], bare, { format: "w3c", unit: "percent" })).not.toThrow();
  });

  it("options.natural stands in for the layout's", () => {
    const [box] = toBoxes([rect], { space: { width: 1000, height: 666.67 } }, {
      format: "coco",
      natural: { width: 2400, height: 1600 },
      segmentation: false,
    }).boxes;
    expect(box!.bbox).toEqual([240, 120, 600, 240]);
  });

  it("works in the oriented space: a portrait photo is taller than wide", () => {
    // a 300 x 200 file with EXIF orientation 6 is displayed 200 x 300: space 1000 x 1500, k = 0.2
    const portrait: BoxesLayout = {
      space: { width: 1000, height: 1500 },
      natural: { width: 200, height: 300 },
    };
    const r = shape({ id: "r", type: "rect", x: 500, y: 750, width: 500, height: 750 });
    expect(toBoxes([r], portrait, { format: "coco", segmentation: false }).boxes[0]!.bbox).toEqual([
      100, 150, 100, 150,
    ]);
    expect(toBoxes([r], portrait, { format: "voc" }).boxes[0]).toMatchObject({
      xmin: 101,
      ymin: 151,
      xmax: 200,
      ymax: 300,
    });
  });
});
