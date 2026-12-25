/** What the parts of the text layer ask of the boxes of letters and lines. (Internal.) */
import type { Bounds, Point } from "../contracts";

export const middle =({ x, y, width, height }: Bounds): Point => ({ x: x + width / 2, y: y + height / 2 });

export const isIn = ({ x, y }: Point, box: Bounds): boolean => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;

/** By how much two boxes share the vertical; negative when they are apart. */
export const sharedHeight = (a: Bounds, b: Bounds): number => Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
export const sharedWidth = (a: Bounds, b: Bounds): number => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);

/** Two boxes are on one line when they share half the height of the lower one, so it does not depend on the zoom. */
export const onOneLine = (a: Bounds, b: Bounds): boolean => sharedHeight(a, b) >= Math.min(a.height, b.height) / 2;

/** The box around all of them. There has to be one. */
export const hullOf = (rects: readonly Bounds[]): Bounds => {
  const x = Math.min(...rects.map((rect) => rect.x));
  const y = Math.min(...rects.map((rect) => rect.y));
  return {
    x,
    y,
    width: Math.max(...rects.map((rect) => rect.x + rect.width)) - x,
    height: Math.max(...rects.map((rect) => rect.y + rect.height)) - y,
  };
};
