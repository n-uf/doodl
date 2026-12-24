import type { Bounds, FreehandShape, ShapeId, ShapeStyle } from "../contracts";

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

/** Two corner marks around bounds, top left and bottom right. None where they do not fit. */
export const createInkBrackets: (bounds: Bounds, style: ShapeStyle, options?: InkBracketsOptions) => readonly FreehandShape[] = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};

/** A straight line below bounds. `null` where the inset leaves no width. */
export const createUnderline: (bounds: Bounds, style: ShapeStyle, options?: UnderlineOptions) => FreehandShape | null = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
