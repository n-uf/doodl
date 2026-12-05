/**
 * Export image marks as boxes for other tools: COCO, Pascal VOC, YOLO,
 * percent, and W3C Media Fragments / IIIF.
 *
 * Pure functions, no engine and no DOM. The input is shapes in an
 * `ImageAnnotation` coordinate space: continuous, with the origin at the
 * image's top-left CORNER and one scale on both axes, so a box `x, y, w, h`
 * covers `[x, x + w) x [y, y + h)`. Pixel formats are the space scaled by
 * `natural.width / space.width` (the same factor on both axes), where
 * `natural` is the image as displayed, with EXIF orientation applied (the way
 * YOLO and CVAT read it: a portrait phone photo is taller than wide).
 *
 * Nothing is dropped silently: a shape that has no box (text, an open path, a
 * shape that is not an image mark) is returned in `skipped` with its reason.
 */

import type { DrawShape } from "@n-uf/doodl";

/** A size in the units of whatever it describes. */
export interface ImageSize {
  width: number;
  height: number;
}

/** The space the shapes are in, and (for pixel formats) the image's natural size. */
export interface ExportSpace extends ImageSize {
  /** The image's natural size, oriented (what `onLayout`'s `natural` gives). */
  natural?: ImageSize;
}

export type BoxFormat = "coco" | "voc" | "yolo" | "percent" | "w3c";

/** COCO: pixels of the natural image, 0-indexed, top-left origin, no `+ 1`. */
export interface CocoBox {
  id: string;
  type: string;
  /** `[x, y, width, height]`, 2 decimals */
  bbox: [number, number, number, number];
  /** One polygon as a flat `[x1, y1, x2, y2, ...]` list, 2 decimals (when asked for) */
  segmentation?: number[][];
  /** Polygon area in pixels squared, 2 decimals */
  area: number;
  iscrowd: 0;
}

/** Pascal VOC: pixel indices, 1-based and inclusive by default. */
export interface VocBox {
  id: string;
  type: string;
  xmin: number;
  ymin: number;
  xmax: number;
  ymax: number;
}

/** YOLO: centre format, each value divided by the space's width or height (0-1), 6 decimals. */
export interface YoloBox {
  id: string;
  type: string;
  cx: number;
  cy: number;
  width: number;
  height: number;
}

/** Percent of the space's width and height (0-100), 2 decimals (IIIF `pct:`, Label Studio). */
export interface PercentBox {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A W3C Media Fragments `xywh` region, as the fragment string and as a Web Annotation selector. */
export interface W3cBox {
  id: string;
  type: string;
  /** For example `xywh=pixel:120,60,300,120` */
  fragment: string;
  selector: {
    type: "FragmentSelector";
    conformsTo: "http://www.w3.org/TR/media-frags/";
    value: string;
  };
}

export interface BoxMap {
  coco: CocoBox;
  voc: VocBox;
  yolo: YoloBox;
  percent: PercentBox;
  w3c: W3cBox;
}

/** A shape that got no box, and why. */
export interface SkippedShape {
  id: string;
  type: string;
  reason: string;
}

export interface ToBoxesOptions<F extends BoxFormat = BoxFormat> {
  format: F;
  /** COCO: include `segmentation` (default true) */
  segmentation?: boolean;
  /** Segments of an ellipse's polygon (default 32) */
  ellipseSegments?: number;
  /** VOC: 1-based inclusive indices (default true); false writes the values without the `+ 1` */
  vocOneBased?: boolean;
  /** W3C: `"pixel"` (default) or `"percent"` (integers, as the grammar says) */
  unit?: "pixel" | "percent";
  /** The natural size when `space.natural` is not set */
  natural?: ImageSize;
}

type Pt = [number, number];

interface Geometry {
  /** The shape's outline as a polygon, in space units */
  polygon: Pt[];
  /** Its axis-aligned bounds, in space units */
  bounds: { x: number; y: number; width: number; height: number };
}

const round = (n: number, decimals: number): number => {
  const f = 10 ** decimals;
  const r = Math.round(n * f) / f;
  return r === 0 ? 0 : r;
};

/** Rotate `p` by `degrees` (clockwise on a canvas, y down) about `c`. */
function rotate(p: Pt, c: Pt, degrees: number): Pt {
  if (!degrees) return p;
  const a = (degrees * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const dx = p[0] - c[0];
  const dy = p[1] - c[1];
  return [c[0] + dx * cos - dy * sin, c[1] + dx * sin + dy * cos];
}

function boundsOf(points: Pt[]): Geometry["bounds"] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

const isNum = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);

function pointsOf(value: unknown): Pt[] | null {
  if (!Array.isArray(value)) return null;
  const out: Pt[] = [];
  for (const p of value as Array<{ x?: unknown; y?: unknown }>) {
    if (!p || !isNum(p.x) || !isNum(p.y)) return null;
    out.push([p.x, p.y]);
  }
  return out;
}

/** The polygon and bounds of a shape, or why it has none. */
function geometryOf(
  shape: Record<string, unknown>,
  segments: number,
): Geometry | string {
  switch (shape.type) {
    case "rect": {
      const { x, y, width, height } = shape;
      if (!isNum(x) || !isNum(y) || !isNum(width) || !isNum(height)) {
        return "its coordinates are not finite numbers";
      }
      const c: Pt = [x + width / 2, y + height / 2];
      const rotation = isNum(shape.rotation) ? shape.rotation : 0;
      const corners: Pt[] = [
        [x, y],
        [x + width, y],
        [x + width, y + height],
        [x, y + height],
      ];
      const polygon = corners.map((p) => rotate(p, c, rotation));
      return { polygon, bounds: boundsOf(polygon) };
    }
    case "ellipse": {
      const { cx, cy, rx, ry } = shape;
      if (!isNum(cx) || !isNum(cy) || !isNum(rx) || !isNum(ry)) {
        return "its coordinates are not finite numbers";
      }
      const rotation = isNum(shape.rotation) ? shape.rotation : 0;
      const polygon: Pt[] = [];
      for (let i = 0; i < segments; i++) {
        const a = (2 * Math.PI * i) / segments;
        polygon.push(rotate([cx + rx * Math.cos(a), cy + ry * Math.sin(a)], [cx, cy], rotation));
      }
      // exact bounds of the (rotated) ellipse, not of its polygon
      const t = (rotation * Math.PI) / 180;
      const hw = Math.hypot(rx * Math.cos(t), ry * Math.sin(t));
      const hh = Math.hypot(rx * Math.sin(t), ry * Math.cos(t));
      return {
        polygon,
        bounds: { x: cx - hw, y: cy - hh, width: 2 * hw, height: 2 * hh },
      };
    }
    case "polygon":
    case "freehand": {
      if (shape.type === "freehand" && shape.closed !== true) {
        return "an open freehand path is a stroke, not an area, so it has no box";
      }
      const points = pointsOf(shape.points);
      if (!points) return "its points are not finite numbers";
      if (points.length < 3) return "it has fewer than 3 points";
      return { polygon: points, bounds: boundsOf(points) };
    }
    case "text":
      return "text has no box: its width is only an estimate without a canvas";
    case "text-highlight":
    case "region":
      return "it is not a mark on an image";
    default:
      return `there is no box for a "${String(shape.type)}" shape`;
  }
}

/** Polygon area by the shoelace formula. */
function area(polygon: Pt[]): number {
  let sum = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [x1, y1] = polygon[i]!;
    const [x2, y2] = polygon[(i + 1) % polygon.length]!;
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

/** Integer region that covers `[from, to]`, kept inside `[0, limit]`. */
function covering(from: number, to: number, limit: number): [number, number] {
  const lo = Math.min(limit, Math.max(0, Math.floor(from + 1e-9)));
  const hi = Math.min(limit, Math.max(lo, Math.ceil(to - 1e-9)));
  return [lo, hi - lo];
}

/**
 * Boxes for COCO, Pascal VOC, YOLO, percent or W3C Media Fragments, from shapes
 * in an `ImageAnnotation` space (see the file's header for the conventions).
 *
 * - **COCO**: `bbox` is `[x, y, w, h]` in natural pixels, 0-indexed, no offset,
 *   with `segmentation` (the outline as one polygon: a rect's 4 corners, rotated
 *   if it is; an ellipse as `ellipseSegments` points, 32 by default; a polygon's
 *   or closed freehand's points) and its `area`.
 * - **VOC**: `xmin = round(x) + 1`, `ymin = round(y) + 1`, `xmax = round(x + w)`,
 *   `ymax = round(y + h)`, clamped to `[1, W] x [1, H]`; `vocOneBased: false`
 *   leaves the `+ 1` off (and clamps to `[0, W] x [0, H]`).
 * - **YOLO**: centre x, centre y, width, height, divided by the space's width
 *   and height, 6 decimals. Needs no natural size.
 * - **percent**: x, y, width, height as percent of the space, 2 decimals.
 * - **w3c**: `xywh=pixel:` (needs the natural size) or `xywh=percent:`, whole
 *   numbers as the grammar says, widened to cover the box and kept inside the
 *   image; plus the Web Annotation `FragmentSelector`.
 *
 * A rotated shape's box is the bounds of its rotated outline.
 *
 * @throws Error for a pixel format with no natural size
 */
export function toBoxes<F extends BoxFormat>(
  shapes: DrawShape[],
  space: ExportSpace,
  options: ToBoxesOptions<F>,
): { boxes: Array<BoxMap[F]>; skipped: SkippedShape[] } {
  const { format } = options;
  const natural = options.natural ?? space.natural;
  const pixels =
    format === "coco" ||
    format === "voc" ||
    (format === "w3c" && (options.unit ?? "pixel") === "pixel");
  if (pixels && !(natural && natural.width > 0 && natural.height > 0)) {
    throw new Error(
      `toBoxes: "${format}" is in pixels and needs the image's natural size: pass space.natural (onLayout gives it) or options.natural`,
    );
  }
  const k = natural ? natural.width / space.width : 1;
  const segments =
    Number.isInteger(options.ellipseSegments) && options.ellipseSegments! >= 3
      ? options.ellipseSegments!
      : 32;

  const boxes: Array<BoxMap[F]> = [];
  const skipped: SkippedShape[] = [];

  for (const shape of shapes) {
    const raw = shape as unknown as Record<string, unknown>;
    const id = String(raw.id);
    const type = String(raw.type);
    const geometry = geometryOf(raw, segments);
    if (typeof geometry === "string") {
      skipped.push({ id, type, reason: geometry });
      continue;
    }
    const { bounds: b, polygon } = geometry;
    let box: BoxMap[BoxFormat];

    if (format === "coco") {
      const coco: CocoBox = {
        id,
        type,
        bbox: [
          round(b.x * k, 2),
          round(b.y * k, 2),
          round(b.width * k, 2),
          round(b.height * k, 2),
        ],
        area: round(area(polygon) * k * k, 2),
        iscrowd: 0,
      };
      if (options.segmentation !== false) {
        coco.segmentation = [
          polygon.flatMap(([x, y]) => [round(x * k, 2), round(y * k, 2)]),
        ];
      }
      box = coco;
    } else if (format === "voc") {
      const one = options.vocOneBased !== false ? 1 : 0;
      const clamp = (v: number, max: number): number => Math.min(max, Math.max(one, v));
      box = {
        id,
        type,
        xmin: clamp(Math.round(b.x * k) + one, natural!.width),
        ymin: clamp(Math.round(b.y * k) + one, natural!.height),
        xmax: clamp(Math.round((b.x + b.width) * k), natural!.width),
        ymax: clamp(Math.round((b.y + b.height) * k), natural!.height),
      } satisfies VocBox;
    } else if (format === "yolo") {
      box = {
        id,
        type,
        cx: round((b.x + b.width / 2) / space.width, 6),
        cy: round((b.y + b.height / 2) / space.height, 6),
        width: round(b.width / space.width, 6),
        height: round(b.height / space.height, 6),
      } satisfies YoloBox;
    } else if (format === "percent") {
      box = {
        id,
        type,
        x: round((b.x / space.width) * 100, 2),
        y: round((b.y / space.height) * 100, 2),
        width: round((b.width / space.width) * 100, 2),
        height: round((b.height / space.height) * 100, 2),
      } satisfies PercentBox;
    } else {
      const percent = (options.unit ?? "pixel") === "percent";
      const [x, w] = percent
        ? covering(
            (b.x / space.width) * 100,
            ((b.x + b.width) / space.width) * 100,
            100,
          )
        : covering(b.x * k, (b.x + b.width) * k, natural!.width);
      const [y, h] = percent
        ? covering(
            (b.y / space.height) * 100,
            ((b.y + b.height) / space.height) * 100,
            100,
          )
        : covering(b.y * k, (b.y + b.height) * k, natural!.height);
      const fragment = `xywh=${percent ? "percent" : "pixel"}:${x},${y},${w},${h}`;
      box = {
        id,
        type,
        fragment,
        selector: {
          type: "FragmentSelector",
          conformsTo: "http://www.w3.org/TR/media-frags/",
          value: fragment,
        },
      } satisfies W3cBox;
    }
    boxes.push(box as BoxMap[F]);
  }
  return { boxes, skipped };
}
