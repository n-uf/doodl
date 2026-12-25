/** Where a line and its heads run: what is painted is what is hit. */
import type { LineShape, OrientedBox, Point } from "../../contracts";
import { strokeWidthOf, type Trace } from "../common/metrics";
import { boxAround, pathPoints } from "../common/path-points";

export const traceShaft =
  ({ start, end, control }: LineShape): Trace =>
  (path) => {
    path.moveTo(start.x, start.y);
    if (control) path.quadraticCurveTo(control.x, control.y, end.x, end.y);
    else path.lineTo(end.x, end.y);
  };

export const boxOf = (shape: LineShape): OrientedBox => boxAround(pathPoints(traceShaft(shape), true));

/** Half of the angle between the two sides of a head. */
const HEAD_ANGLE = Math.PI / 6;

/** The heads, for a stroke of a width. Each is a stroke too: from one side to the tip, and to the other side. */
export function headsOf({ start, end, control, startHead, endHead }: LineShape, width: number): readonly (readonly Point[])[] {
  const length = Math.min(4 + 4 * width, Math.hypot(end.x - start.x, end.y - start.y) / 2);
  const head = (kind: LineShape["endHead"], tip: Point, other: Point): Point[][] => {
    if (kind !== "arrow" || !length) return [];
    // (a bend that lies on the tip says nothing of its direction)
    const from = control && (control.x !== tip.x || control.y !== tip.y) ? control : other;
    const angle = Math.atan2(from.y - tip.y, from.x - tip.x);
    const side = (turn: number): Point => ({ x: tip.x + length * Math.cos(angle + turn), y: tip.y + length * Math.sin(angle + turn) });
    return [[side(HEAD_ANGLE), tip, side(-HEAD_ANGLE)]];
  };
  return [...head(startHead, start, end), ...head(endHead, end, start)];
}

export const traceHeads =
  (shape: LineShape, width: number): Trace =>
  (path) => {
    for (const head of headsOf(shape, width)) head.forEach(({ x, y }, i) => path[i ? "lineTo" : "moveTo"](x, y));
  };

/** The line with its heads, in one stroke: where they meet, a colour that shines through is not painted twice. */
export const trace =
  (shape: LineShape, width = strokeWidthOf(shape.style)): Trace =>
  (path) => {
    traceShaft(shape)(path);
    traceHeads(shape, width)(path);
  };
