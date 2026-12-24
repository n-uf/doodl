/** The geometry of a turned box. Angles are radians in (-π, π], clockwise on screen. A number that is not finite counts as 0. */
import type { Bounds, OrientedBox, Point } from "../contracts";

/** Rounding of a turn and back, in page units: a corner is still in its box. */
const EPSILON = 1e-9;
const TURN = 2 * Math.PI;

const finite = (value: number): number => (Number.isFinite(value) ? value : 0);

/** An angle brought into (-π, π]. (Internal: the shapes and the select tool keep stored angles in it.) */
export function normalizeAngle(radians: number): number {
  const angle = finite(radians) % TURN;
  return angle > Math.PI ? angle - TURN : angle <= -Math.PI ? angle + TURN : angle;
}

/** `point` turned about `origin`. */
export function rotatePoint(point: Point, origin: Point, radians: number): Point {
  const angle = finite(radians);
  if (angle === 0) return { x: point.x, y: point.y };
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = point.x - origin.x;
  const dy = point.y - origin.y;
  return { x: origin.x + dx * cos - dy * sin, y: origin.y + dx * sin + dy * cos };
}

/** Bounds as a box that is not turned. (Internal.) */
export const toBox = ({ x, y, width, height }: Bounds): OrientedBox => ({ cx: x + width / 2, cy: y + height / 2, width, height, rotation: 0 });

/** The corners of a box: nw, ne, se, sw before it was turned. */
export function getBoxCorners(box: OrientedBox): readonly [Point, Point, Point, Point] {
  const cx = finite(box.cx);
  const cy = finite(box.cy);
  const w = finite(box.width) / 2;
  const h = finite(box.height) / 2;
  const corner = (dx: number, dy: number): Point => rotatePoint({ x: cx + dx, y: cy + dy }, { x: cx, y: cy }, box.rotation);
  return [corner(-w, -h), corner(w, -h), corner(w, h), corner(-w, h)];
}

/** The smallest axis-aligned box around a turned one. */
export function getBoxBounds(box: OrientedBox): Bounds {
  const corners = getBoxCorners(box);
  const xs = corners.map((point) => point.x);
  const ys = corners.map((point) => point.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** Whether a point is in a turned box, or at most `tolerance` away. */
export function isPointInBox(point: Point, box: OrientedBox, tolerance = 0): boolean {
  const center = { x: finite(box.cx), y: finite(box.cy) };
  const local = rotatePoint(point, center, -box.rotation);
  // how far it is outside, along each side
  const dx = Math.max(Math.abs(local.x - center.x) - Math.abs(finite(box.width)) / 2, 0);
  const dy = Math.max(Math.abs(local.y - center.y) - Math.abs(finite(box.height)) / 2, 0);
  return Math.hypot(dx, dy) <= finite(tolerance) + EPSILON;
}

/** The smallest box around all of them. `null` for none. Boxes with a number that is not finite are left out. */
export function unionBounds(bounds: readonly Bounds[]): Bounds | null {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const { x, y, width, height } of bounds) {
    if (!Number.isFinite(x + y + width + height)) continue;
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x + width);
    bottom = Math.max(bottom, y + height);
  }
  return left > right ? null : { x: left, y: top, width: right - left, height: bottom - top };
}
