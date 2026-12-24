import type { Point } from "../../contracts";

const STEP = Math.PI / 12;

/** `point` turned about `origin` to the nearest 15 degrees, as far away as it was. */
export function snapAngle(origin: Point, point: Point): Point {
  const dx = point.x - origin.x;
  const dy = point.y - origin.y;
  const angle = Math.round(Math.atan2(dy, dx) / STEP) * STEP;
  const length = Math.hypot(dx, dy);
  return { x: origin.x + length * Math.cos(angle), y: origin.y + length * Math.sin(angle) };
}
