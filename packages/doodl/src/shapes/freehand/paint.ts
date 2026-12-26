import type { FreehandShape, Point, ShapePainter } from "../../contracts";
import { strokeWidthOf, type Trace, type View } from "../common/metrics";
import { paint, traceBox } from "../common/paint";
import { type PathPoint, pathPoints } from "../common/path-points";
import { boxOf, pressedWidth, trace } from "./outline";

/**
 * The stroke as an area: a ribbon along the path. Where the path turns too sharply for the ribbon to follow, it
 * ends in a round end and begins again, so it has no holes.
 */
const traceRibbon =
  (points: readonly PathPoint[], halfWidth: (at: number) => number): Trace =>
  (path) => {
    let left: Point[] = [];
    let right: Point[] = [];
    const end = ({ x, y, at }: PathPoint): void => {
      const sides = [...left, ...right.reverse()];
      sides.forEach((side, i) => path[i ? "lineTo" : "moveTo"](side.x, side.y));
      if (sides.length) path.closePath();
      traceBox({ cx: x, cy: y, width: 2 * halfWidth(at), height: 2 * halfWidth(at), rotation: 0 }, Infinity)(path);
      left = [];
      right = [];
    };
    /** The direction from one point to the next, as a vector of the length 1. */
    const way = (a: PathPoint, b: PathPoint): Point => {
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      return { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    };
    const apart = points.filter((point, i) => !i || point.x !== points[i - 1]!.x || point.y !== points[i - 1]!.y);
    end(apart[0]!);
    for (let i = 1; i < apart.length; i++) {
      const from = apart[i - 1]!;
      const to = apart[i]!;
      const next = apart[i + 1];
      const along = way(from, to);
      const put = (point: PathPoint, { x, y }: Point): void => {
        const half = halfWidth(point.at) / Math.hypot(x, y);
        left.push({ x: point.x + y * half, y: point.y - x * half });
        right.push({ x: point.x - y * half, y: point.y + x * half });
      };
      if (!left.length) put(from, along);
      const after = next && way(to, next);
      const cos = after ? along.x * after.x + along.y * after.y : -1;
      const sin = after ? Math.abs(along.x * after.y - along.y * after.x) : 0;
      // A gentle turn: on its inner side neither piece is used up.
      const isGentle = after && cos > 0.5 && sin * halfWidth(to.at) < Math.min(Math.hypot(to.x - from.x, to.y - from.y), Math.hypot(next.x - to.x, next.y - to.y));
      put(to, isGentle ? { x: along.x + after.x, y: along.y + after.y } : along);
      if (!isGentle) end(to);
    }
  };

function render(ctx: CanvasRenderingContext2D, shape: FreehandShape, view: View): void {
  const { style, closed, pathMode } = shape;
  const halfWidth = pressedWidth(shape, view);
  const isLinear = pathMode === "linear";
  const [first] = shape.points;
  if (!first) return;
  // (a canvas paints nothing of a path without length, so a stroke that never moved is a dot, however many points it has)
  const isDot = shape.points.every(({ x, y }) => x === first.x && y === first.y);
  paint(
    ctx,
    style,
    view,
    boxOf(shape),
    (pen) => {
      if (closed) pen.fill(trace(shape));
      if (halfWidth) pen.stroke(traceRibbon(pathPoints(trace(shape)), halfWidth), { width: 0 });
      else if (isDot) {
        const w = strokeWidthOf(style, view);
        if (w) pen.stroke(traceBox({ cx: first.x, cy: first.y, width: w, height: w, rotation: 0 }, Infinity), { width: 0 });
      } else pen.stroke(trace(shape));
    },
    0,
    isLinear ? "butt" : "round",
    isLinear ? "miter" : "round"
  );
}

/** Paints a stroke of a pen, as wide as it was pressed. */
export const freehandPainter: ShapePainter<"freehand", FreehandShape> = { type: "freehand", render };
