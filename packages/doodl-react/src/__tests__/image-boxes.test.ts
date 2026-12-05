/**
 * `toBoxes` against hand-computed values for a 1200 x 800 image shown in the
 * relative space (1000 x 666.67 units): one factor, k = 1200 / 1000 = 1.2, on
 * both axes.
 */

import type { DrawShape } from "@n-uf/doodl";
import { describe, expect, it } from "vitest";
import { toBoxes, type ExportSpace } from "../image-boxes";

const space: ExportSpace = {
  width: 1000,
  height: 666.67,
  natural: { width: 1200, height: 800 },
};

const shape = (s: Record<string, unknown>): DrawShape => s as unknown as DrawShape;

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
  rotation: 90,
});
const circle = shape({ id: "e1", type: "ellipse", cx: 600, cy: 400, rx: 100, ry: 100 });
const tilted = shape({
  id: "e2",
  type: "ellipse",
  cx: 600,
  cy: 400,
  rx: 100,
  ry: 50,
  rotation: 90,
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

describe("toBoxes: COCO", () => {
  it("a rect is its pixel bbox (0-indexed, no offset), its corners and its area", () => {
    const { boxes, skipped } = toBoxes([rect], space, { format: "coco" });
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
    const [box] = toBoxes([rotated], space, { format: "coco" }).boxes;
    expect(box!.bbox).toEqual([540, 300, 120, 240]);
    expect(box!.segmentation).toEqual([[660, 300, 660, 540, 540, 540, 540, 300]]);
    expect(box!.area).toBe(28800);
  });

  it("an ellipse is its exact bounds and a 32-point polygon", () => {
    const [box] = toBoxes([circle], space, { format: "coco" }).boxes;
    expect(box!.bbox).toEqual([600, 360, 240, 240]);
    const polygon = box!.segmentation![0]!;
    expect(polygon).toHaveLength(64); // 32 points
    expect(polygon.slice(0, 2)).toEqual([840, 480]); // angle 0: (700, 400) units
    expect(polygon.slice(16, 18)).toEqual([720, 600]); // a quarter turn: (600, 500)
    expect(box!.area).toBeCloseTo(16 * 1e4 * Math.sin(Math.PI / 16) * 1.44, 1);
  });

  it("ellipseSegments sets the polygon's point count", () => {
    const [box] = toBoxes([circle], space, { format: "coco", ellipseSegments: 8 }).boxes;
    expect(box!.segmentation![0]).toHaveLength(16);
  });

  it("a rotated ellipse's bbox is exact, not the polygon's", () => {
    const [box] = toBoxes([tilted], space, { format: "coco" }).boxes;
    expect(box!.bbox).toEqual([660, 360, 120, 240]);
  });

  it("a polygon and a closed freehand map to the same segmentation", () => {
    const { boxes } = toBoxes([triangle, closedPath], space, { format: "coco" });
    for (const box of boxes) {
      expect(box.bbox).toEqual([120, 120, 240, 240]);
      expect(box.segmentation).toEqual([[120, 120, 360, 120, 240, 360]]);
      expect(box.area).toBe(28800);
    }
  });

  it("segmentation: false leaves it out", () => {
    const [box] = toBoxes([rect], space, { format: "coco", segmentation: false }).boxes;
    expect("segmentation" in box!).toBe(false);
  });
});

describe("toBoxes: Pascal VOC", () => {
  it("is 1-based and inclusive: +1 on the minima only", () => {
    const [box] = toBoxes([rect], space, { format: "voc" }).boxes;
    expect(box).toEqual({ id: "r1", type: "rect", xmin: 121, ymin: 61, xmax: 420, ymax: 180 });
  });

  it("vocOneBased: false writes the values without the +1", () => {
    const [box] = toBoxes([rect], space, { format: "voc", vocOneBased: false }).boxes;
    expect(box).toMatchObject({ xmin: 120, ymin: 60, xmax: 420, ymax: 180 });
  });

  it("rounds to whole pixels and clamps to the image", () => {
    const big = shape({ id: "big", type: "rect", x: 900, y: 600, width: 200, height: 100 });
    const [clamped] = toBoxes([big], space, { format: "voc" }).boxes;
    // x 900 -> 1080 (+1 = 1081), x + w 1100 -> 1320 clamped to 1200; y 600 -> 720 (+1), 700 -> 840 clamped to 800
    expect(clamped).toMatchObject({ xmin: 1081, ymin: 721, xmax: 1200, ymax: 800 });
    const tiny = shape({ id: "tiny", type: "rect", x: 0.4, y: 0.4, width: 0.4, height: 0.4 });
    // 0.48 px rounds to 0 (+1 = 1); 0.96 px rounds to 1
    expect(toBoxes([tiny], space, { format: "voc" }).boxes[0]).toMatchObject({
      xmin: 1,
      ymin: 1,
      xmax: 1,
      ymax: 1,
    });
    expect(toBoxes([tiny], space, { format: "voc", vocOneBased: false }).boxes[0]).toMatchObject({
      xmin: 0,
      ymin: 0,
      xmax: 1,
      ymax: 1,
    });
  });
});

describe("toBoxes: YOLO", () => {
  it("is the normalised centre format, by the space's width and height", () => {
    const [box] = toBoxes([rect], space, { format: "yolo" }).boxes;
    // centre (225, 100), size (250, 100): 100 / 666.67 = 0.14999925 -> 0.149999
    expect(box).toEqual({
      id: "r1",
      type: "rect",
      cx: 0.225,
      cy: 0.149999,
      width: 0.25,
      height: 0.149999,
    });
  });

  it("rounds to 6 decimals and needs no natural size", () => {
    const small = shape({ id: "s", type: "rect", x: 1, y: 1, width: 1, height: 1 });
    const [box] = toBoxes([small], { width: 1000, height: 666.67 }, { format: "yolo" }).boxes;
    // cy = 1.5 / 666.67 = 0.00224998875 -> 0.00225
    expect(box).toMatchObject({ cx: 0.0015, cy: 0.00225, width: 0.001, height: 0.0015 });
  });
});

describe("toBoxes: percent", () => {
  it("is each axis over the space, times 100, 2 decimals", () => {
    const [box] = toBoxes([rect], { width: 1000, height: 666.67 }, { format: "percent" }).boxes;
    expect(box).toEqual({ id: "r1", type: "rect", x: 10, y: 7.5, width: 25, height: 15 });
  });
});

describe("toBoxes: W3C Media Fragments and IIIF", () => {
  it("xywh=pixel: is the pixel box in whole numbers", () => {
    const [box] = toBoxes([rect], space, { format: "w3c" }).boxes;
    expect(box!.fragment).toBe("xywh=pixel:120,60,300,120");
    expect(box!.selector).toEqual({
      type: "FragmentSelector",
      conformsTo: "http://www.w3.org/TR/media-frags/",
      value: "xywh=pixel:120,60,300,120",
    });
  });

  it("xywh=percent: is whole percents widened to cover the box", () => {
    // x 10..35 %, y 7.4999..22.4999 % -> 7..23
    const [box] = toBoxes([rect], { width: 1000, height: 666.67 }, { format: "w3c", unit: "percent" }).boxes;
    expect(box!.fragment).toBe("xywh=percent:10,7,25,16");
  });

  it("pixel regions are widened to whole pixels and kept inside the image", () => {
    const odd = shape({ id: "o", type: "rect", x: 100.3, y: 50.3, width: 100.1, height: 50.1 });
    // x 120.36 -> 120, right 240.48 -> 241; y 60.36 -> 60, bottom 120.48 -> 121
    expect(toBoxes([odd], space, { format: "w3c" }).boxes[0]!.fragment).toBe("xywh=pixel:120,60,121,61");
    const over = shape({ id: "v", type: "rect", x: 900, y: 600, width: 200, height: 100 });
    expect(toBoxes([over], space, { format: "w3c" }).boxes[0]!.fragment).toBe("xywh=pixel:1080,720,120,80");
  });
});

describe("toBoxes: what has no box", () => {
  const skipSet = [
    shape({ id: "o1", type: "freehand", closed: false, points: [{ x: 1, y: 1 }, { x: 5, y: 5 }, { x: 9, y: 1 }] }),
    shape({ id: "t1", type: "text", text: "hi", x: 1, y: 1, fontSize: 16 }),
    shape({ id: "h1", type: "text-highlight", rects: [] }),
    shape({ id: "g1", type: "region", rects: [] }),
    shape({ id: "p2", type: "polygon", points: [{ x: 1, y: 1 }, { x: 2, y: 2 }] }),
    shape({ id: "z1", type: "spiral" }),
    shape({ id: "n1", type: "rect", x: Number.NaN, y: 0, width: 1, height: 1 }),
  ];

  it("lists each one with its id, type and reason, and drops none silently", () => {
    const { boxes, skipped } = toBoxes([rect, ...skipSet], space, { format: "coco" });
    expect(boxes.map((b) => b.id)).toEqual(["r1"]);
    expect(skipped.map((s) => [s.id, s.type])).toEqual([
      ["o1", "freehand"],
      ["t1", "text"],
      ["h1", "text-highlight"],
      ["g1", "region"],
      ["p2", "polygon"],
      ["z1", "spiral"],
      ["n1", "rect"],
    ]);
    const reason = (id: string): string => skipped.find((s) => s.id === id)!.reason;
    expect(reason("o1")).toMatch(/open freehand.*stroke/);
    expect(reason("t1")).toMatch(/text has no box/);
    expect(reason("h1")).toMatch(/not a mark on an image/);
    expect(reason("g1")).toMatch(/not a mark on an image/);
    expect(reason("p2")).toMatch(/fewer than 3 points/);
    expect(reason("z1")).toMatch(/no box for a "spiral"/);
    expect(reason("n1")).toMatch(/not finite/);
  });

  it("the same shapes are skipped in every format", () => {
    for (const format of ["coco", "voc", "yolo", "percent", "w3c"] as const) {
      expect(toBoxes(skipSet, space, { format }).skipped).toHaveLength(skipSet.length);
    }
  });
});

describe("toBoxes: the natural size", () => {
  it("a pixel format without it throws a clear error", () => {
    const bare = { width: 1000, height: 666.67 };
    expect(() => toBoxes([rect], bare, { format: "coco" })).toThrow(/natural size/);
    expect(() => toBoxes([rect], bare, { format: "voc" })).toThrow(/natural size/);
    expect(() => toBoxes([rect], bare, { format: "w3c" })).toThrow(/natural size/);
    // the formats that do not need it do not throw
    expect(() => toBoxes([rect], bare, { format: "yolo" })).not.toThrow();
    expect(() => toBoxes([rect], bare, { format: "percent" })).not.toThrow();
    expect(() => toBoxes([rect], bare, { format: "w3c", unit: "percent" })).not.toThrow();
  });

  it("options.natural stands in for space.natural", () => {
    const [box] = toBoxes([rect], { width: 1000, height: 666.67 }, {
      format: "coco",
      natural: { width: 2400, height: 1600 },
      segmentation: false,
    }).boxes;
    expect(box!.bbox).toEqual([240, 120, 600, 240]);
  });

  it("works in the oriented space: a portrait photo is taller than wide", () => {
    // a 300 x 200 file with EXIF orientation 6 is displayed 200 x 300: space 1000 x 1500, k = 0.2
    const portrait: ExportSpace = { width: 1000, height: 1500, natural: { width: 200, height: 300 } };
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
