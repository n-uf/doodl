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
 * Every box is clipped to the image. A shape that is wholly outside it, or has
 * no width or height left, gets no box and is listed in `skipped` with the
 * reason; nothing is dropped silently.
 */

import type { BaseShape } from "@n-uf/doodl";

/** A size in the units of whatever it describes. */
export interface ImageSize {
  width: number;
  height: number;
}

/**
 * What `toBoxes` needs to know about the space: `onLayout`'s layout as it is,
 * or `{ space, natural? }`, or the `space` that `readImageDocument` returns
 * (`{ width, height, natural? }`).
 */
export type BoxesLayout =
  | { space: ImageSize; natural?: ImageSize }
  | (ImageSize & { natural?: ImageSize });

export type BoxFormat = "coco" | "voc" | "yolo" | "percent" | "w3c";

/**
 * COCO geometry for one mark: pixels of the natural image, 0-indexed, top-left
 * origin, no `+ 1`. It is not a drop-in COCO annotation: the host maps `id`
 * and `type` to its own `image_id` and `category_id`.
 */
export interface CocoBox {
  id: string;
  type: string;
  /** `[x, y, width, height]`, clipped to the image, 2 decimals */
  bbox: [number, number, number, number];
  /**
   * The outline clipped to the image as one polygon, a flat `[x1, y1, x2, y2, ...]`
   * list, 2 decimals (when asked for; left out for an open path)
   */
  segmentation?: number[][];
  /** Area of the clipped polygon in pixels squared (of the bbox for an open path), 2 decimals */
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

/** YOLO: centre format divided by the image's width and height (0-1), 6 decimals. */
export interface YoloBox {
  id: string;
  type: string;
  cx: number;
  cy: number;
  width: number;
  height: number;
}

/** Percent of the image's width and height (0-100), 2 decimals (IIIF `pct:`, Label Studio). */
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

/** A shape that got no box, or no segmentation, and why. */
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
  /** The natural size when the layout has none */
  natural?: ImageSize;
}

type Pt = [number, number];

interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Geometry {
  /** The outline as a polygon, in space units; null for an open path (a stroke has no area) */
  polygon: Pt[] | null;
  /** Its axis-aligned bounds, in space units (widened by the stroke for an open path) */
  bounds: Bounds;
}

const round = (n: number, decimals: number): number => {
  const f = 10 ** decimals;
  const r = Math.round(n * f) / f;
  return r === 0 ? 0 : r;
};

/** Rotate `p` by `radians` (clockwise on a canvas, y down) about `c`. */
function rotate(p: Pt, c: Pt, radians: number): Pt {
  if (!radians) return p;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const dx = p[0] - c[0];
  const dy = p[1] - c[1];
  return [c[0] + dx * cos - dy * sin, c[1] + dx * sin + dy * cos];
}

function boundsOf(points: Pt[]): Bounds {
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

/** The bounds of a stroke through points, half its width wider (a screen-space stroke has no width in space units). */
function strokedBounds(points: Pt[], style: unknown): Bounds {
  const { strokeWidth, screenSpaceStroke } = (style ?? {}) as { strokeWidth?: unknown; screenSpaceStroke?: unknown };
  const half = isNum(strokeWidth) && screenSpaceStroke !== true ? Math.max(0, strokeWidth) / 2 : 0;
  const { x, y, width, height } = boundsOf(points);
  return { x: x - half, y: y - half, width: width + 2 * half, height: height + 2 * half };
}

/** Where a quadratic curve turns back, along x and along y. */
function turnsOf(start: Pt, control: Pt, end: Pt): Pt[] {
  const at = (axis: 0 | 1, t: number): number =>
    (1 - t) ** 2 * start[axis] + 2 * t * (1 - t) * control[axis] + t ** 2 * end[axis];
  return ([0, 1] as const).flatMap((axis): Pt[] => {
    const t = (start[axis] - control[axis]) / (start[axis] - 2 * control[axis] + end[axis]);
    return t > 0 && t < 1 ? [[at(0, t), at(1, t)]] : [];
  });
}

/** The outline and bounds of a shape, or why it has none. */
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
      const hw = Math.hypot(rx * Math.cos(rotation), ry * Math.sin(rotation));
      const hh = Math.hypot(rx * Math.sin(rotation), ry * Math.cos(rotation));
      return {
        polygon,
        bounds: { x: cx - hw, y: cy - hh, width: 2 * hw, height: 2 * hh },
      };
    }
    case "polygon":
    case "freehand": {
      const points = pointsOf(shape.points);
      if (!points) return "its points are not finite numbers";
      if (shape.type === "freehand" && shape.closed !== true) {
        // an open path: no area, so no polygon; its box is the points' bounds
        // widened by half the stroke
        if (points.length < 1) return "it has no points";
        return { polygon: null, bounds: strokedBounds(points, shape.style) };
      }
      if (points.length < 3) return "it has fewer than 3 points";
      return { polygon: points, bounds: boundsOf(points) };
    }
    case "line": {
      const points = pointsOf([shape.start, shape.end, ...(shape.control ? [shape.control] : [])]);
      if (!points) return "its points are not finite numbers";
      const [start, end, control] = points as [Pt, Pt, Pt?];
      // a stroke, as an open path is; a bent one reaches farthest where its curve turns back
      return { polygon: null, bounds: strokedBounds([start, end, ...(control ? turnsOf(start, control, end) : [])], shape.style) };
    }
    case "text":
      return "text has no box: its width is only an estimate without a canvas";
    case "text-markup":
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

/** Keep the part of a polygon on one side of an axis-aligned line (one Sutherland-Hodgman pass). */
function clipSide(points: Pt[], axis: 0 | 1, limit: number, keepAbove: boolean): Pt[] {
  const inside = (p: Pt): boolean => (keepAbove ? p[axis] >= limit : p[axis] <= limit);
  const out: Pt[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    const aIn = inside(a);
    const bIn = inside(b);
    if (aIn) out.push(a);
    if (aIn !== bIn) {
      const t = (limit - a[axis]) / (b[axis] - a[axis]);
      const p: Pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      p[axis] = limit;
      out.push(p);
    }
  }
  return out;
}

/** A polygon clipped to the image `[0, W] x [0, H]`. */
function clipPolygon(polygon: Pt[], W: number, H: number): Pt[] {
  let out = clipSide(polygon, 0, 0, true);
  if (out.length) out = clipSide(out, 0, W, false);
  if (out.length) out = clipSide(out, 1, 0, true);
  if (out.length) out = clipSide(out, 1, H, false);
  // a corner on the edge is clipped into two points at the same place: keep one
  return out.filter((p, i) => {
    const prev = out[(i + out.length - 1) % out.length]!;
    return out.length < 2 || Math.abs(p[0] - prev[0]) > 1e-9 || Math.abs(p[1] - prev[1]) > 1e-9;
  });
}

/** Bounds clipped to the image; null when nothing is left (no width or no height). */
function clipBounds(b: Bounds, W: number, H: number): Bounds | null {
  const x0 = Math.max(b.x, 0);
  const y0 = Math.max(b.y, 0);
  const x1 = Math.min(b.x + b.width, W);
  const y1 = Math.min(b.y + b.height, H);
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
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
 * `layout` is `onLayout`'s layout (or `{ space, natural? }`, or what
 * `readImageDocument` returns as `space`).
 *
 * Vertical values (YOLO, percent, W3C percent) are divided by the image's exact
 * height in space units, `space.width * natural.height / natural.width`, which
 * equals `space.height` for the relative and pixels spaces but not for an
 * explicit space of another aspect; without `natural` they use `space.height`
 * (rounded to 2 decimals in the relative space, so pass `natural` for exact
 * values).
 *
 * Every box is clipped to the image; a shape with nothing left (wholly outside,
 * or no width or no height) is skipped with the reason "outside the image".
 *
 * - **COCO**: `bbox` is `[x, y, w, h]` in natural pixels, 0-indexed, no offset,
 *   with `segmentation` (the outline clipped to the image, as one polygon: a
 *   rect's 4 corners, rotated if it is; an ellipse as `ellipseSegments` points,
 *   32 by default; a polygon's or closed freehand's points) and its `area`.
 *   Not a drop-in COCO annotation: the host maps `id` and `type` to its own
 *   `image_id` and `category_id`.
 * - **VOC**: `xmin = round(x) + 1`, `ymin = round(y) + 1`, `xmax = round(x + w)`,
 *   `ymax = round(y + h)`, within `[1, W] x [1, H]`; `vocOneBased: false`
 *   leaves the `+ 1` off (and works within `[0, W] x [0, H]`).
 * - **YOLO**: centre x, centre y, width, height over the image's width and
 *   height, 6 decimals. Needs no natural size.
 * - **percent**: x, y, width, height as percent of the image, 2 decimals.
 * - **w3c**: `xywh=pixel:` (needs the natural size) or `xywh=percent:`, whole
 *   numbers widened to cover the box and kept inside the image; plus the Web
 *   Annotation `FragmentSelector`.
 *
 * A rotated shape's box is the bounds of its rotated outline. A line and an open
 * freehand path have a box (their bounds widened by half the stroke width, without a line's arrow heads) in every
 * format, but no segmentation: that is recorded in `skipped` while the box is
 * still emitted.
 *
 * @throws Error for a pixel format with no natural size
 */
export function toBoxes<F extends BoxFormat>(
  shapes: readonly BaseShape[],
  layout: BoxesLayout,
  options: ToBoxesOptions<F>,
): { boxes: Array<BoxMap[F]>; skipped: SkippedShape[] } {
  const { format } = options;
  const space: ImageSize = "space" in layout ? layout.space : layout;
  const natural = options.natural ?? layout.natural;
  const pixels =
    format === "coco" ||
    format === "voc" ||
    (format === "w3c" && (options.unit ?? "pixel") === "pixel");
  if (pixels && !(natural && natural.width > 0 && natural.height > 0)) {
    throw new Error(
      `toBoxes: "${format}" is in pixels and needs the image's natural size: pass layout.natural (onLayout gives it) or options.natural`,
    );
  }
  const W = space.width;
  // the image's exact height in space units
  const H = natural && natural.width > 0 ? (W * natural.height) / natural.width : space.height;
  const k = natural ? natural.width / W : 1;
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
    // A closed outline is clipped first and its box is the clipped outline's:
    // the shape's own bounds can reach past what is left of it (a triangle
    // across the corner), or overlap the image with nothing of the shape in it
    // (a diamond beside the corner). An ellipse keeps its exact bounds only when
    // the clipping cut nothing. An open path keeps its clipped, widened bounds.
    const clippedOutline = geometry.polygon ? clipPolygon(geometry.polygon, W, H) : null;
    let b: Bounds | null;
    if (clippedOutline) {
      const gb = geometry.bounds;
      const uncut = gb.x >= 0 && gb.y >= 0 && gb.x + gb.width <= W && gb.y + gb.height <= H;
      const kept = clippedOutline.length >= 3 && area(clippedOutline) > 1e-9;
      b = !kept ? null : uncut ? gb : boundsOf(clippedOutline);
      if (b && !(b.width > 0 && b.height > 0)) b = null;
    } else {
      b = clipBounds(geometry.bounds, W, H);
    }
    if (!b) {
      skipped.push({ id, type, reason: "outside the image (no width or height of it is left)" });
      continue;
    }
    let box: BoxMap[BoxFormat];

    if (format === "coco") {
      const polygon = clippedOutline;
      const bbox: CocoBox["bbox"] = [
        round(b.x * k, 2),
        round(b.y * k, 2),
        round(b.width * k, 2),
        round(b.height * k, 2),
      ];
      const coco: CocoBox = {
        id,
        type,
        bbox,
        area: polygon ? round(area(polygon) * k * k, 2) : round(b.width * k * b.height * k, 2),
        iscrowd: 0,
      };
      if (options.segmentation !== false) {
        if (polygon && polygon.length >= 3) {
          coco.segmentation = [polygon.flatMap(([x, y]) => [round(x * k, 2), round(y * k, 2)])];
        } else if (!geometry.polygon) {
          skipped.push({
            id,
            type,
            reason: "segmentation: an open path is a stroke, not an area (the box is still given)",
          });
        }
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
        cx: round((b.x + b.width / 2) / W, 6),
        cy: round((b.y + b.height / 2) / H, 6),
        width: round(b.width / W, 6),
        height: round(b.height / H, 6),
      } satisfies YoloBox;
    } else if (format === "percent") {
      box = {
        id,
        type,
        x: round((b.x / W) * 100, 2),
        y: round((b.y / H) * 100, 2),
        width: round((b.width / W) * 100, 2),
        height: round((b.height / H) * 100, 2),
      } satisfies PercentBox;
    } else {
      const percent = (options.unit ?? "pixel") === "percent";
      const [x, w] = percent
        ? covering((b.x / W) * 100, ((b.x + b.width) / W) * 100, 100)
        : covering(b.x * k, (b.x + b.width) * k, natural!.width);
      const [y, h] = percent
        ? covering((b.y / H) * 100, ((b.y + b.height) / H) * 100, 100)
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
