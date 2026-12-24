import type { Bounds, OrientedBox, Point } from "../contracts";

/** `point` turned about `origin`. */
export const rotatePoint: (point: Point, origin: Point, radians: number) => Point = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};

/** The corners of a box: nw, ne, se, sw before it was turned. */
export const getBoxCorners: (box: OrientedBox) => readonly [Point, Point, Point, Point] = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};

/** The smallest axis-aligned box around a turned one. */
export const getBoxBounds: (box: OrientedBox) => Bounds = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};

/** Whether a point is in a turned box, or at most `tolerance` away. */
export const isPointInBox: (point: Point, box: OrientedBox, tolerance?: number) => boolean = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};

/** The smallest box around all of them. `null` for none. */
export const unionBounds: (bounds: readonly Bounds[]) => Bounds | null = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
