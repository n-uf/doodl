import type { Point } from "../contracts";

/** Leaves out points that are at most `epsilon` off the line (Ramer-Douglas-Peucker; default 2 page units). */
export const simplifyPath: (points: readonly Point[], epsilon?: number) => readonly Point[] = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
