import type { Point } from "../contracts";
import { distanceToSegment } from "./common/path-geometry";

/**
 * Leaves out points that are at most `epsilon` off the line (Ramer-Douglas-Peucker; default 2 page units).
 * The points that stay are the same objects.
 */
export const simplifyPath: (points: readonly Point[], epsilon?: number) => readonly Point[] = (points, epsilon = 2) => {
  const last = points.length - 1;
  if (last < 2) return [...points];
  const kept = new Set([0, last]);
  // (a list, not a recursion: a long spiral would go too deep)
  const open: (readonly [from: number, to: number])[] = [[0, last]];
  for (let part = open.pop(); part; part = open.pop()) {
    const [from, to] = part;
    let farthest = epsilon;
    let at = 0;
    for (let i = from + 1; i < to; i++) {
      const distance = distanceToSegment(points[i]!, points[from]!, points[to]!);
      if (distance > farthest) {
        farthest = distance;
        at = i;
      }
    }
    if (!at) continue;
    kept.add(at);
    open.push([from, at], [at, to]);
  }
  return points.filter((_, i) => kept.has(i));
};
