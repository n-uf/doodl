import type { HandleName, OrientedBox, Point } from "../contracts";

/** The handle of a selection's box at a point, or `null`. The handles are a fixed size on screen, so it asks for the scale. */
export const hitTestHandle: (
  box: OrientedBox,
  point: Point,
  options?: { readonly scale?: number; readonly rotatable?: boolean }
) => HandleName | null = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};

/** The CSS cursor of a handle, on a box turned by `rotation`. */
export const getHandleCursor: (handle: HandleName, rotation?: number) => string = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
