/** Where a pen went and how wide its stroke is there: what is painted is what is hit. */
import type { FreehandShape, OrientedBox } from "../../contracts";
import { strokeWidthOf, type Trace, type View } from "../common/metrics";
import { boxAround, pathPoints } from "../common/path-points";

/** The middle of the pen's way: curves through the middles between the points, or straight from point to point. */
export const trace =
  ({ points, pathMode, closed }: FreehandShape): Trace =>
  (path) => {
    if (!points.length) return;
    points.forEach(({ x, y }, i) => {
      const next = points[i + 1];
      if (!i) path.moveTo(x, y);
      else if (next && pathMode !== "linear") path.quadraticCurveTo(x, y, (x + next.x) / 2, (y + next.y) / 2);
      else path.lineTo(x, y);
    });
    // (a single point is a dot)
    if (closed || points.length === 1) path.closePath();
  };

export const boxOf = (shape: FreehandShape): OrientedBox => boxAround(pathPoints(trace(shape), true));

/**
 * Half of the stroke's width along the path, for a pen that was pressed more here and less there. `null`: it is
 * the same everywhere. Half pressed, as a mouse is, gives the style's width.
 */
export function pressedWidth({ points, pressures, pathMode, style }: FreehandShape, view?: View): ((at: number) => number) | null {
  const { length } = points;
  const width = strokeWidthOf(style, view);
  if (!width || style.strokeDash?.length || pressures?.length !== length || pressures.every((pressure) => pressure === pressures[0])) return null;
  /** At the end of a piece: the middle of a curve's next two points, or the point. */
  const pressureAt = (i: number): number => {
    const pressure = pressures[i % length]!;
    return i && i < length - 1 && pathMode !== "linear" ? (pressure + pressures[i + 1]!) / 2 : pressure;
  };
  return (at) => {
    const i = Math.floor(at);
    const pressure = pressureAt(i) + (at - i) * (pressureAt(Math.ceil(at)) - pressureAt(i));
    return Math.max(width * (0.1 + 0.8 * pressure), (view?.minStrokePx ?? 0) / (view?.scale || 1) / 2);
  };
}
