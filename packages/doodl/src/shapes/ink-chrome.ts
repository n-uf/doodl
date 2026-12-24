import type { Bounds, FreehandShape, Point, ShapeId, ShapeStyle } from "../contracts";
import { createFreehand } from "./freehand";

export interface InkBracketsOptions {
  /** Gap between the bounds and the brackets (default 2). */
  readonly pad?: number;
  /** The longest an arm gets (default 10). */
  readonly armMax?: number;
  /** The ids are `<prefix>:tl` and `<prefix>:br`. Left out: new ids. */
  readonly idPrefix?: string;
}

export interface UnderlineOptions {
  /** Gap below the bounds (default 0). */
  readonly gap?: number;
  /** Taken off each side (default 0). */
  readonly inset?: number;
  readonly maxWidth?: number;
  /** Where a line that `maxWidth` shortens sits (default `"start"`). */
  readonly align?: "start" | "center" | "end";
  readonly id?: ShapeId;
}

/** Straight from point to point. */
const polyline = (points: readonly Point[], style: ShapeStyle, id: ShapeId | undefined): FreehandShape =>
  createFreehand({ points, closed: false, pathMode: "linear", style, id });

/** Two corner marks around bounds, top left and bottom right. None where they do not fit. */
export const createInkBrackets: (bounds: Bounds, style: ShapeStyle, options?: InkBracketsOptions) => readonly FreehandShape[] = (
  { x, y, width, height },
  style,
  { pad = 2, armMax = 10, idPrefix } = {}
) => {
  const arm = Math.min(armMax, width / 3, height / 2);
  if (!(arm > 0)) return [];
  const mark = (cornerX: number, cornerY: number, along: number, name: string): FreehandShape =>
    polyline(
      [
        { x: cornerX, y: cornerY + along },
        { x: cornerX, y: cornerY },
        { x: cornerX + along, y: cornerY },
      ],
      style,
      idPrefix === undefined ? undefined : `${idPrefix}:${name}`
    );
  return [mark(x - pad, y - pad, arm, "tl"), mark(x + width + pad, y + height + pad, -arm, "br")];
};

/** A straight line below bounds. `null` where the inset leaves no width. */
export const createUnderline: (bounds: Bounds, style: ShapeStyle, options?: UnderlineOptions) => FreehandShape | null = (
  bounds,
  style,
  { gap = 0, inset = 0, maxWidth = Infinity, align = "start", id } = {}
) => {
  const room = bounds.width - 2 * inset;
  const length = Math.min(maxWidth, room);
  if (!(length > 0)) return null;
  const x = bounds.x + inset + (room - length) * { start: 0, center: 0.5, end: 1 }[align];
  const y = bounds.y + bounds.height + gap;
  return polyline(
    [
      { x, y },
      { x: x + length, y },
    ],
    style,
    id
  );
};
