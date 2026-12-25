/** What the models of shapes that are a path of points share: hits, painted bounds, and where a change takes the points. */
import type { Bounds, HitTestResult, OrientedBox, Point, ShapeStyle, TransformOp } from "../../contracts";
import { rotatePoint } from "../../kernel/geometry";
import { isPainted } from "../../kernel/styles";
import { movePoint } from "./box-geometry";
import { paintedBounds, strokeWidthOf, type Trace } from "./metrics";
import { boundsOf, boxAround, type PathPoint, pathPoints } from "./path-points";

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
