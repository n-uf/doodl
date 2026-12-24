import type { FreehandShape, OrientedBox, Point, ShapeDef, ShapeInit } from "../contracts";
import { defineShape } from "../kernel/define";
import { isNumber, isPoint, isShape, makeShape } from "./common/fields";
import { paint, strokeWidthOf, traceBox, type Trace, type View } from "./common/paint";
import { boxAround, hitPath, pathBounds, pathOf, type PathPoint, pathPoints, pointMap } from "./common/path";
import { svgOf } from "./common/svg";

/** The middle of the pen's way: curves through the middles between the points, or straight from point to point. */
const trace =
  ({ points, pathMode, closed }: FreehandShape): Trace =>
  (path) => {
    points.forEach(({ x, y }, i) => {
      const next = points[i + 1];
      if (!i) path.moveTo(x, y);
      else if (next && pathMode !== "linear") path.quadraticCurveTo(x, y, (x + next.x) / 2, (y + next.y) / 2);
      else path.lineTo(x, y);
    });
    // (a single point is a dot)
    if (closed || points.length === 1) path.closePath();
  };

const boxOf = (shape: FreehandShape): OrientedBox => boxAround(pathPoints(trace(shape), true));

/**
 * Half of the stroke's width along the path, for a pen that was pressed more here and less there. `null`: it is
 * the same everywhere. Half pressed, as a mouse is, gives the style's width.
 */
function pressedWidth({ points, pressures, pathMode, style }: FreehandShape, view?: View): ((at: number) => number) | null {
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
  if (!shape.points.length) return;
  paint(
    ctx,
    style,
    view,
    boxOf(shape),
    (pen) => {
      if (closed) pen.fill(trace(shape));
      if (halfWidth) pen.stroke(traceRibbon(pathPoints(trace(shape)), halfWidth), { width: 0 });
      else pen.stroke(trace(shape));
    },
    0,
    isLinear ? "butt" : "round",
    isLinear ? "miter" : "round"
  );
}

/** A stroke of a pen, as wide as it was pressed where the pen says so. */
export const freehandShape: ShapeDef<"freehand", FreehandShape> = /* @__PURE__ */ defineShape<"freehand", FreehandShape>({
  type: "freehand",
  capabilities: { rotatable: true, resizable: true },
  getOBB: boxOf,
  getAABB(shape) {
    const { style, points, closed, pressures = [] } = shape;
    const halfWidth = pressedWidth(shape);
    const widest = halfWidth ? strokeWidthOf(style) * (0.1 + 0.8 * Math.max(...pressures)) : undefined;
    return pathBounds(style, trace(shape), shape.pathMode === "linear" && !halfWidth ? points : [], closed, widest);
  },
  hitTest: (shape, point, tolerance) =>
    hitPath(pathOf(shape, trace(shape)), point, shape.style, shape.closed, tolerance, pressedWidth(shape) ?? undefined),
  applyTransform: (shape, op) => ({ ...shape, points: shape.points.map(pointMap(op, boxOf(shape))) }),
  render,
  toSVG: (shape, svg) => svgOf(render, shape, svg),
  validate: (raw): raw is FreehandShape =>
    isShape<FreehandShape>(
      raw,
      "freehand",
      [],
      ({ points, pressures, closed }) =>
        Array.isArray(points) &&
        points.every(isPoint) &&
        typeof closed === "boolean" &&
        (pressures === undefined || (Array.isArray(pressures) && pressures.every(isNumber)))
    ),
});

/** A new stroke. */
export const createFreehand: (init: ShapeInit<FreehandShape>) => FreehandShape = (init) => makeShape("freehand", init);
