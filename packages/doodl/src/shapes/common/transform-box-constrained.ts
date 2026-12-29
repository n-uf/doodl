/** `transformBox` for a box that keeps its proportions or has limits. A file of its own: a bundle without it has nothing of it. */
import type { OrientedBox, TransformOp } from "../../contracts";
import { rotatePoint } from "../../kernel/geometry";
import { transformBox } from "./box-geometry";

export interface BoxTransformConstraints {
  /** Keep `width / height` constant across `resizeOBB` and `scale` (default `false`). */
  readonly lockAspect?: boolean;
  readonly minWidth?: number;
  readonly maxWidth?: number;
  readonly minHeight?: number;
  readonly maxHeight?: number;
}

/** Less than this is rounding, and also the least length of a side: a box does not vanish. */
const EPSILON = 1e-6;

/** Where the limits contradict each other the lower one holds. */
const clamp = (value: number, min: number, max: number): number => Math.max(Math.min(value, max), min, EPSILON);

/** How much a factor changes a side. One that turns it inside out, or leaves nothing of it, changes it most. */
const changeOf = (grow: number): number => (grow > 0 ? Math.abs(Math.log(grow)) : Infinity);

/** Which way a side grows, from how far that moved the middle: 1 or -1, its opposite side stays; 0, the middle does. */
const directionOf = (shift: number, change: number): number =>
  // (a middle that stays is off by rounding, which has a sign too)
  Math.abs(change) > EPSILON && Math.abs(shift) > EPSILON * Math.abs(change) ? Math.sign(shift * change) : 0;

/**
 * As `transformBox`, within limits, for the `applyTransform` of a shape of your own such as a picture or a stamp. In a
 * resize what the handle's drag leaves in place (the opposite corner or side, or the middle) stays there. The box is
 * never turned inside out: a handle that is dragged past the opposite one makes it as small as it may be.
 */
export function transformBoxConstrained(box: OrientedBox, op: TransformOp, constraints: BoxTransformConstraints = {}): OrientedBox {
  const { lockAspect, minWidth, maxWidth, minHeight, maxHeight } = constraints;
  const isFree = !lockAspect && [minWidth, maxWidth, minHeight, maxHeight].every((limit) => limit === undefined);
  if (isFree || op.kind === "translate" || op.kind === "rotate") return transformBox(box, op);

  const { cx, cy, width, height, rotation } = box;
  const isLocked = lockAspect && width > 0 && height > 0;
  const limit = (toWidth: number, toHeight: number) => ({
    width: clamp(toWidth, minWidth ?? 0, maxWidth ?? Infinity),
    height: clamp(toHeight, minHeight ?? 0, maxHeight ?? Infinity),
  });
  /** Both sides by one factor, the nearest one that is within the limits of both. */
  const growBy = (factor: number) => {
    const grow = clamp(
      factor,
      Math.max((minWidth ?? 0) / width, (minHeight ?? 0) / height),
      Math.min((maxWidth ?? Infinity) / width, (maxHeight ?? Infinity) / height)
    );
    return { width: width * grow, height: height * grow };
  };

  if (op.kind === "scale") {
    const next = transformBox(box, op);
    return { ...next, ...(isLocked ? growBy(Math.sqrt(Math.abs(op.sx * op.sy))) : limit(next.width, next.height)) };
  }

  const toWidth = op.flipX ? -op.box.width : op.box.width;
  const toHeight = op.flipY ? -op.box.height : op.box.height;
  const growX = toWidth / width;
  const growY = toHeight / height;
  const size = isLocked ? growBy(changeOf(growX) >= changeOf(growY) ? growX : growY) : limit(toWidth, toHeight);
  const middle = { x: cx, y: cy };
  const moved = rotatePoint({ x: op.box.cx, y: op.box.cy }, middle, -rotation);
  const { x, y } = rotatePoint(
    {
      x: cx + (directionOf(moved.x - cx, toWidth - width) * (size.width - width)) / 2,
      y: cy + (directionOf(moved.y - cy, toHeight - height) * (size.height - height)) / 2,
    },
    middle,
    rotation
  );
  return { cx: x, cy: y, ...size, rotation };
}
