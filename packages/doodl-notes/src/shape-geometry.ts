/**
 * Geometry the overlay needs on the marks: keeping them inside the area they were drawn in, and the box they cover.
 *
 * Pure functions over plain shape data (no DOM), so they run in Node.
 */

import { getBoxBounds, unionBounds } from "@n-uf/doodl";
import type { Point } from "@n-uf/doodl";
import { moveMark, schema } from "./marks";
import type { Mark } from "./marks";
import type { NoteBox } from "./notes";

/** Below this size (px) a rect or ellipse is a line or a dot, not a mark worth keeping. */
const MIN_EXTENT = 1;

const clamp = (value: number, max: number): number => Math.min(max, Math.max(0, value));

/** The box of a mark's geometry (turned, if it is), without its stroke. */
const boxOf = (mark: Mark): NoteBox => getBoxBounds(schema.getDef(mark.type)!.getOBB(mark));

/**
 * Clamp a mark to the canvas's logical size: a note never extends past the
 * area it was drawn in. Every point is moved inside `[0, width] x [0, height]`.
 *
 * Returns null when nothing usable is left (a rect or ellipse squeezed to a
 * line, a path squeezed to one point), which happens to a mark drawn entirely
 * outside the canvas. A turned rect or ellipse has no side to cut at the edge: it is
 * kept whole while any of it is inside.
 */
export function clampShape(mark: Mark, width: number, height: number): Mark | null {
  const inside = ({ x, y }: Point): Point => ({ x: clamp(x, width), y: clamp(y, height) });
  const same = (points: readonly Point[]): boolean => points.every(({ x, y }) => x === points[0]!.x && y === points[0]!.y);
  if (mark.type === "freehand") {
    const points = mark.points.map(inside);
    return same(points) ? null : { ...mark, points };
  }
  if (mark.type === "line") {
    const [start, end] = [inside(mark.start), inside(mark.end)];
    return same([start, end]) ? null : { ...mark, start, end, ...(mark.control ? { control: inside(mark.control) } : {}) };
  }
  const box = boxOf(mark);
  const [from, to] = [inside(box), inside({ x: box.x + box.width, y: box.y + box.height })];
  const size = { width: to.x - from.x, height: to.y - from.y };
  if (size.width < MIN_EXTENT || size.height < MIN_EXTENT) return null;
  if (mark.rotation || (size.width === box.width && size.height === box.height)) return mark;
  if (mark.type === "rect") return { ...mark, ...from, ...size };
  return { ...mark, cx: (from.x + to.x) / 2, cy: (from.y + to.y) / 2, rx: size.width / 2, ry: size.height / 2 };
}

/**
 * A mark scaled by `scale` and moved by (dx, dy): a note's mark in anchor px put where it is on the screen. The stroke
 * is scaled with it (the layer draws marks through a scaled canvas).
 */
export function placeShape(mark: Mark, scale: number, dx: number, dy: number): Mark {
  if (scale === 1) return moveMark(mark, dx, dy);
  const { strokeWidth } = mark.style;
  const scaled = schema.transform(mark, { kind: "scale", origin: { x: 0, y: 0 }, sx: scale, sy: scale });
  return moveMark(strokeWidth === undefined ? scaled : { ...scaled, style: { ...mark.style, strokeWidth: strokeWidth * scale } }, dx, dy);
}

/** The box that holds all marks (their geometry, not their stroke), or null for none. */
export const shapesBox = (marks: readonly Mark[]): NoteBox | null => unionBounds(marks.map(boxOf));

/** Half the widest stroke, plus a pixel for anti-aliasing: how far marks reach past their geometry. */
export function strokePad(marks: readonly Mark[]): number {
  let widest = 0;
  for (const mark of marks) widest = Math.max(widest, mark.style.strokeWidth ?? 2);
  return Math.ceil(widest / 2) + 2;
}

/** The box the marks are drawn in, in anchor px: their geometry with room for the stroke (and for the heads of an arrow). Undefined for no marks. */
export function marksExtent(marks: readonly Mark[]): NoteBox | undefined {
  const heads = marks.filter((mark) => mark.type === "line").map((mark) => schema.bounds(mark));
  const box = unionBounds([...marks.map(boxOf), ...heads]);
  if (!box) return undefined;
  const pad = strokePad(marks);
  return { x: box.x - pad, y: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2 };
}

/** Grow a box so it is at least `min` px on each side, around its centre (anchoring wants a box with some area). */
export function atLeast(box: NoteBox, min: number): NoteBox {
  const width = Math.max(box.width, min);
  const height = Math.max(box.height, min);
  return { x: box.x - (width - box.width) / 2, y: box.y - (height - box.height) / 2, width, height };
}
