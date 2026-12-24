/** What shapes that are a path of points share. */
import type { Bounds, HitTestResult, OrientedBox, Point, ShapeStyle, TransformOp } from "../../contracts";
import { rotatePoint, unionBounds } from "../../kernel/geometry";
import { movePoint } from "./box";
import { isPainted, paintedBounds, strokeWidthOf, type Trace } from "./paint";

/** A point of a path. The whole part of `at` counts the pieces before it, the rest is how far it is in its own. */
export interface PathPoint extends Point {
  readonly at: number;
}

/** How far the straight pieces of a curve may be off it, in page units. */
const FLATNESS = 0.05;
const MAX_STEPS = 256;

/**
 * The points of a path, a curve in short straight pieces. With `isHull` a curve has only the points
 * where it goes farthest, and its end: enough for its bounds, and exact.
 */
export function pathPoints(trace: Trace, isHull = false): readonly PathPoint[] {
  const points: PathPoint[] = [];
  let count = 0;
  const add = (x: number, y: number): void => void points.push({ x, y, at: count++ });
  trace({
    moveTo: add,
    lineTo: add,
    quadraticCurveTo(cx, cy, x, y) {
      const from = points.at(-1)!;
      const bendX = from.x - 2 * cx + x;
      const bendY = from.y - 2 * cy + y;
      const mix = (a: number, c: number, b: number, t: number): number => (1 - t) * ((1 - t) * a + 2 * t * c) + t * t * b;
      const put = (tx: number, ty: number): void => void points.push({ x: mix(from.x, cx, x, tx), y: mix(from.y, cy, y, ty), at: count - 1 + tx });
      if (isHull) {
        const inside = (t: number): number => (t > 0 && t < 1 ? t : 0);
        put(inside((from.x - cx) / bendX), inside((from.y - cy) / bendY));
      } else {
        const steps = Math.min(Math.ceil(Math.sqrt(Math.hypot(bendX, bendY) / (4 * FLATNESS))), MAX_STEPS);
        for (let i = 1; i < steps; i++) put(i / steps, i / steps);
      }
      add(x, y);
    },
    ellipse() {},
    closePath: () => add(points[0]!.x, points[0]!.y),
  });
  return points;
}

const paths = /* @__PURE__ */ new WeakMap<object, readonly PathPoint[]>();

/** The path of a shape for a hit test, kept as long as the shape is. */
export function pathOf(shape: object, trace: Trace): readonly PathPoint[] {
  let path = paths.get(shape);
  if (!path) paths.set(shape, (path = pathPoints(trace)));
  return path;
}

export function distanceToSegment({ x, y }: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.min(Math.max(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy) || 0, 0), 1);
  return Math.hypot(x - a.x - t * dx, y - a.y - t * dy);
}

/**
 * Whether a point is on a path, or in it by the rule a canvas fills with. `halfWidth` is half of the stroke at
 * a point of it.
 */
export function hitPath(
  path: readonly PathPoint[],
  point: Point,
  style: ShapeStyle,
  isFilled: boolean,
  tolerance: number,
  halfWidth: (at: number) => number = () => strokeWidthOf(style) / 2
): HitTestResult {
  const hasStroke = strokeWidthOf(style) > 0;
  let turns = 0;
  let isNear = false;
  path.forEach((b, i) => {
    const a = path[i - 1] ?? b;
    isNear ||= distanceToSegment(point, a, b) <= Math.max(halfWidth(a.at), halfWidth(b.at)) + tolerance;
    if (a.y <= point.y !== b.y <= point.y && a.x + ((point.y - a.y) / (b.y - a.y)) * (b.x - a.x) > point.x) turns += b.y > a.y ? 1 : -1;
  });
  if (isFilled && isPainted(style.fill) && (turns || (isNear && !hasStroke))) return { hit: true, part: "fill" };
  return hasStroke && isNear ? { hit: true, part: "stroke" } : { hit: false };
}

const boundsOf = (points: readonly Point[]): Bounds =>
  unionBounds(points.map(({ x, y }) => ({ x, y, width: 0, height: 0 }))) ?? { x: 0, y: 0, width: 0, height: 0 };

/** The box around points, not turned. */
export function boxAround(points: readonly Point[]): OrientedBox {
  const { x, y, width, height } = boundsOf(points);
  return { cx: x + width / 2, cy: y + height / 2, width, height, rotation: 0 };
}

/**
 * The painted bounds of a path. `corners`: its points, where straight pieces meet in them and `join` is what a
 * style that names none gets. A mitred corner sticks out.
 */
export function pathBounds(
  style: ShapeStyle,
  trace: Trace,
  corners: readonly Point[] = [],
  isClosed = false,
  halfWidth = strokeWidthOf(style) / 2
): Bounds {
  const { strokeLineJoin = "miter", strokeLineCap, miterLimit = 10 } = style;
  // (a square cap at an angle goes out by its diagonal)
  const reach = halfWidth * (strokeLineCap === "square" ? Math.SQRT2 : 1);
  const { x, y, width, height } = boundsOf(pathPoints(trace, true));
  const points: Point[] = [
    { x: x - reach, y: y - reach },
    { x: x + width + reach, y: y + height + reach },
  ];
  if (strokeLineJoin === "miter" && reach) {
    corners.forEach((point, i) => {
      const from = (other: Point | undefined): Point => {
        const dx = point.x - (other?.x ?? NaN);
        const dy = point.y - (other?.y ?? NaN);
        return { x: dx / Math.hypot(dx, dy), y: dy / Math.hypot(dx, dy) };
      };
      const a = from(corners[i - 1] ?? (isClosed ? corners.at(-1) : undefined));
      const b = from(corners[i + 1] ?? (isClosed ? corners[0] : undefined));
      const cos = a.x * b.x + a.y * b.y;
      const out = halfWidth / Math.sqrt(1 - cos * cos);
      // (nearly straight: nothing sticks out)
      if (cos > -0.99 && 2 / (1 - cos) <= miterLimit * miterLimit) points.push({ x: point.x + (a.x + b.x) * out, y: point.y + (a.y + b.y) * out });
    });
  }
  return paintedBounds(style, boxAround(points), 0);
}

/** Where a change takes the points of a shape whose box is `box`. */
export function pointMap(op: TransformOp, box: OrientedBox): (point: Point) => Point {
  if (op.kind !== "resizeOBB") return (point) => movePoint(point, op);
  const { cx, cy, width, height, rotation } = op.box;
  const sx = (op.flipX ? -width : width) / (box.width || 1);
  const sy = (op.flipY ? -height : height) / (box.height || 1);
  return ({ x, y }) => rotatePoint({ x: cx + (x - box.cx) * sx, y: cy + (y - box.cy) * sy }, { x: cx, y: cy }, rotation);
}
