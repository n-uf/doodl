/**
 * Saving and loading image marks with the space they are in.
 *
 * A saved document of `@n-uf/doodl/state` with one page, and the space in its metadata:
 *
 *   { "format": "doodl.state", "version": 2,
 *     "pages": [{ "id": "main", "size": { "width": 1000, "height": 666.67 },
 *                 "shapes": [ ... in space units ... ] }],
 *     "metadata": { "space": { "kind": "image", "width": 1000, "height": 666.67,
 *                              "natural": { "width": 1200, "height": 800 } } } }
 *
 * Releases up to 26.12 wrote version 1, with `space` beside the list of shapes; it is read too. The reader
 * is lenient: a file with no `space`, or one of a kind this release does not know, is read as shapes in "the
 * current component space".
 */

import { createDocument, type BaseShape, type PageSnapshot } from "@n-uf/doodl";
import { parseState, serializeState } from "@n-uf/doodl/state";
import { annotationSchema, type AnnotationShape } from "./annotation-document";
import { warnOnce } from "./dev-warn";
import type { ImageSize } from "./image-boxes";

/** The saved `space` of an image document. */
export interface ImageSpace {
  kind: "image";
  /** The space's width in its units (1000 for the relative space) */
  width: number;
  /** The space's height, 2 decimals */
  height: number;
  /** The image's natural size, oriented, when the document was saved (optional) */
  natural?: ImageSize;
}

/**
 * What `toImageDocument` needs: `onLayout`'s `ImageAnnotationLayout` has it
 * (`space` and `natural`).
 */
export interface ImageDocumentLayout {
  space: ImageSize;
  natural?: ImageSize;
}

/** What `readImageDocument` returns. */
export interface ImageDocument {
  /** The shapes: as saved, or rescaled to `target` when one was given and the file had a space */
  shapes: PageSnapshot<AnnotationShape>;
  /** The saved space; null for a file with none, or of an unknown kind (read as the current space) */
  space: ImageSpace | null;
  /** The shapes were rescaled from the saved space to `target` (the same factor on both axes) */
  rescaled: boolean;
  /**
   * The saved space's aspect ratio is more than 1 % off `target`'s: the file
   * was made for another picture, or a crop of this one. Nothing is stretched
   * (one factor by width), and the file is not changed.
   */
  aspectMismatch: boolean;
}

const round = (n: number, decimals: number): number => {
  const f = 10 ** decimals;
  const r = Math.round(n * f) / f;
  return r === 0 ? 0 : r;
};

const GEOMETRY_KEYS = new Set([
  "x",
  "y",
  "width",
  "height",
  "cx",
  "cy",
  "rx",
  "ry",
  "maxWidth",
  "fontSize",
]);

/** Style lengths in space units (CSS pixels when `screenSpaceStroke` is set: those stay). */
const STYLE_LENGTHS = new Set([
  "strokeWidth",
  "strokeDash",
  "strokeDashOffset",
  "cornerRadius",
]);
/** (A shadow and an outline's glow are in CSS pixels, so they are not rescaled.) */
const OUTLINE_LENGTHS = new Set(["strokeWidth", "offset", "strokeDash", "armLength"]);
/** The box behind a text. */
const BOX_LENGTHS = new Set(["strokeWidth", "cornerRadius", "padding"]);
/** Points and boxes inside a shape. */
const NESTED_KEYS = new Set(["points", "rects", "start", "end", "control"]);

function scaleNumbers(value: unknown, k: number, decimals: number): unknown {
  if (typeof value === "number") return round(value * k, decimals);
  if (Array.isArray(value)) return value.map((v) => scaleNumbers(v, k, decimals));
  return value;
}

/** Geometry of a shape, or of a point or rect inside one: only the known coordinate keys. */
function scaleGeometry(value: unknown, k: number): unknown {
  if (Array.isArray(value)) return value.map((v) => scaleGeometry(v, k));
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (GEOMETRY_KEYS.has(key) && typeof item === "number") {
      out[key] = round(item * k, 2);
    } else if (NESTED_KEYS.has(key)) {
      out[key] = scaleGeometry(item, k);
    } else if (key === "box" && item && typeof item === "object") {
      out[key] = scaleLengths(item, BOX_LENGTHS, k);
    } else if (key === "style") {
      out[key] = scaleStyle(item, k);
    } else {
      out[key] = item;
    }
  }
  return out;
}

function scaleStyle(style: unknown, k: number): unknown {
  if (!style || typeof style !== "object") return style;
  const s = style as Record<string, unknown>;
  const screen = s.screenSpaceStroke === true;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(s)) {
    if (STYLE_LENGTHS.has(key) && !screen) out[key] = scaleNumbers(item, k, 4);
    else if (key === "outline" && item && typeof item === "object" && !screen) {
      out[key] = scaleLengths(item, OUTLINE_LENGTHS, k);
    } else out[key] = item;
  }
  return out;
}

function scaleLengths(value: object, keys: Set<string>, k: number): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    out[key] = keys.has(key) ? scaleNumbers(item, k, 4) : item;
  }
  return out;
}

/**
 * Shapes from one space to another, with ONE factor for both axes
 * (`to.width / from.width`, so circles stay circles and rotation stays true):
 * the coordinates, and the lengths in space units (stroke width, dashes, corner
 * radius, text size and box width, outline width and offset); a
 * `screenSpaceStroke` stroke keeps its CSS pixels, and so do a shadow and a
 * glow (always CSS pixels). Coordinates are rounded to 2 decimals, lengths to 4. The
 * heights are not used: a different aspect is the caller's to check. Returns
 * the same array when the factor is 1.
 */
export function rescaleShapes<TShape extends BaseShape>(
  shapes: readonly TShape[],
  from: ImageSize,
  to: ImageSize,
): readonly TShape[] {
  const k = to.width / from.width;
  if (!Number.isFinite(k) || k <= 0) {
    throw new Error("rescaleShapes: the sizes need a positive width");
  }
  if (k === 1) return shapes;
  return shapes.map((shape) => scaleGeometry(shape, k) as TShape);
}

const isSize = (v: unknown): v is ImageSize =>
  !!v &&
  typeof v === "object" &&
  Number.isFinite((v as ImageSize).width) &&
  Number.isFinite((v as ImageSize).height) &&
  (v as ImageSize).width > 0 &&
  (v as ImageSize).height > 0;

/**
 * Save shapes (from `onShapesChange`, in the space `layout` describes) as a
 * doodl.state JSON document with the space recorded, so the file says what its
 * numbers are relative to and loads at any size. Shapes that are not to be saved
 * (their behavior is not persisted) are left out.
 */
export function toImageDocument(
  shapes: PageSnapshot<AnnotationShape>,
  layout: ImageDocumentLayout,
): string {
  const space: ImageSpace = {
    kind: "image",
    width: layout.space.width,
    height: round(layout.space.height, 2),
  };
  if (isSize(layout.natural)) {
    space.natural = { width: layout.natural.width, height: layout.natural.height };
  }
  const doc = createDocument({
    schema: annotationSchema,
    pages: [{ id: "main", size: { width: space.width, height: space.height }, shapes }],
  });
  return JSON.stringify(serializeState(doc, { metadata: { space } }));
}

/**
 * Read a document written by `toImageDocument` (a JSON string or a parsed
 * object). Any doodl.state is accepted: a file with no `space`, or one of a kind
 * this release does not know (a development warning names it), comes back with
 * `space: null`, its shapes untouched, to be used in the current component space.
 *
 * With `target` (the space the component is in now, `onLayout`'s `space`) and a
 * saved space, the shapes are rescaled to it by the one factor on both axes, so a
 * file saved in pixels loads in the relative space and back. A saved aspect more
 * than 1 % off the target's is reported as `aspectMismatch`, never stretched.
 *
 * Invalid shapes are left out. Throws for what is no saved drawing, or is from a newer doodl.
 */
export function readImageDocument(
  json: string | unknown,
  target?: ImageSize,
): ImageDocument {
  const parsed: unknown = typeof json === "string" ? JSON.parse(json) : json;
  const { state } = parseState(parsed, annotationSchema);
  const shapes = state.pages.flatMap((page) => page.shapes);
  const raw = state.metadata?.space ?? (parsed as { space?: unknown } | null)?.space;
  let space: ImageSpace | null = null;
  if (raw !== undefined) {
    const candidate = raw as {
      kind?: unknown;
      width?: unknown;
      height?: unknown;
      natural?: unknown;
    } | null;
    const natural = candidate?.natural;
    if (candidate && candidate.kind === "image" && isSize(candidate)) {
      space = {
        kind: "image",
        width: candidate.width,
        height: candidate.height,
      };
      if (isSize(natural)) {
        space.natural = { width: natural.width, height: natural.height };
      }
    } else {
      warnOnce(
        `space-kind:${JSON.stringify((candidate as { kind?: unknown } | null)?.kind)}`,
        `the document's space is not one this release reads (kind ${JSON.stringify((candidate as { kind?: unknown } | null)?.kind)}); its shapes are used as they are, in the current space.`,
      );
    }
  }
  if (!space || !isSize(target)) {
    return { shapes, space, rescaled: false, aspectMismatch: false };
  }
  const aspectMismatch =
    Math.abs(target.height / target.width / (space.height / space.width) - 1) > 0.01;
  const factor = target.width / space.width;
  const rescaled = Math.abs(factor - 1) > 1e-9;
  return {
    shapes: rescaled ? rescaleShapes(shapes, space, target) : shapes,
    space,
    rescaled,
    aspectMismatch,
  };
}
