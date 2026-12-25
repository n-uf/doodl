/** The geometry of a box: what a rect and an ellipse share (`isRound` tells which), and where a change takes a box or a point. */
import type { HitTestResult, OrientedBox, Point, ShapeStyle, TransformOp } from "../../contracts";
import { normalizeAngle, rotatePoint } from "../../kernel/geometry";
import { strokeShift, strokeWidthOf } from "./metrics";

/** Rounding of a turn and back: a point of the edge is still on it. */
const EPSILON = 1e-9;

/** How far the stroke goes out of the box. */
export const boxReach = (style: ShapeStyle, box: OrientedBox): number => {
  const width = strokeWidthOf(style);
  return strokeShift(style, box, width) + width / 2;
};

export function hitBox(style: ShapeStyle, box: OrientedBox, point: Point, tolerance: number, isRound = false): HitTestResult {
  const { x, y } = rotatePoint(point, { x: box.cx, y: box.cy }, -box.rotation);
  /** Whether the point is in the box when each side is moved out by so much. */
  const isInside = (by: number): boolean => {
    const w = box.width / 2 + by;
    const h = box.height / 2 + by;
    const dx = Math.abs(x - box.cx);
    const dy = Math.abs(y - box.cy);
    return w >= 0 && h >= 0 && (isRound ? Math.hypot(dx / w, dy / h) <= 1 + EPSILON : dx <= w + EPSILON && dy <= h + EPSILON);
  };
  const width = strokeWidthOf(style);
  if (style.fill && style.fill !== "none" && isInside(width ? 0 : tolerance)) return { hit: true, part: "fill" };
  const outer = boxReach(style, box) + tolerance;
  return width && isInside(outer) && !isInside(outer - width - 2 * tolerance) ? { hit: true, part: "stroke" } : { hit: false };
}

/** Where a change takes a point. (A resize goes by the box, see `transformBox` and `pointMap`.) */
export function movePoint(point: Point, op: Exclude<TransformOp, { readonly kind: "resizeOBB" }>): Point {
  if (op.kind === "translate") return { x: point.x + op.dx, y: point.y + op.dy };
  const { origin } = op;
  if (op.kind === "rotate") return rotatePoint(point, origin, op.deltaRad);
  return { x: origin.x + (point.x - origin.x) * op.sx, y: origin.y + (point.y - origin.y) * op.sy };
}

/**
 * A box after a change, for the `applyTransform` of a shape of your own that is a box. It stays a box: a turned one
 * that is scaled by two factors keeps its angles.
 */
export function transformBox(box: OrientedBox, op: TransformOp): OrientedBox {
  if (op.kind === "resizeOBB") return op.box;
  const { x, y } = movePoint({ x: box.cx, y: box.cy }, op);
  let { width, height, rotation } = box;
  if (op.kind === "rotate") rotation = normalizeAngle(rotation + op.deltaRad);
  if (op.kind === "scale") {
    const { sx, sy } = op;
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    width *= Math.hypot(cos * sx, sin * sy);
    height *= Math.hypot(sin * sx, cos * sy);
    if (sx * sy < 0) rotation = normalizeAngle(-rotation);
  }
  return { cx: x, cy: y, width, height, rotation };
}
