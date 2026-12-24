import type { HandleName, OrientedBox, Point } from "../contracts";
import { normalizeAngle, rotatePoint } from "../kernel/geometry";

/** The side of a handle, in CSS pixels. */
export const HANDLE_SIZE = 9;
/** How far around a handle it is still hit, in CSS pixels. */
const HANDLE_TOLERANCE = 5;
/** From the box to the middle of the rotate handle, in CSS pixels. */
const ROTATE_DISTANCE = 24;
/** A side that is shorter on screen has no handle in its middle, where it would cover those of the corners. */
const MIN_SIDE = 24;

type BoxHandle = Exclude<HandleName, "rotate">;

/** Clockwise from the top: each is an eighth of a turn on. */
const AROUND: readonly BoxHandle[] = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];
const CURSORS_AROUND = ["ns", "nesw", "ew", "nwse"];

/** Where a handle is on its box, from the middle: -1, 0 or 1 along each side. */
export const directionOf = (handle: BoxHandle): Point => ({
  x: Number(handle.includes("e")) - Number(handle.includes("w")),
  y: Number(handle.includes("s")) - Number(handle.includes("n")),
});

export interface HandleOptions {
  /** CSS pixels per page unit (default 1). */
  readonly scale?: number;
  /** Whether there is a rotate handle (default `true`). */
  readonly rotatable?: boolean;
  /** Whether there are the handles that resize (default `true`). */
  readonly resizable?: boolean;
  /** Only the corners' (default `false`): a box that keeps its proportions. */
  readonly cornersOnly?: boolean;
  /** The rotate handle is under the box (default `false`: above it). */
  readonly rotateBelow?: boolean;
}

export interface PlacedHandle {
  readonly name: HandleName;
  /** In page units, on the box as it is turned. */
  readonly point: Point;
}

/** A point of a turned box, given from its middle and before it is turned. */
export const fromLocal = ({ cx, cy, rotation }: OrientedBox, x: number, y: number): Point =>
  rotatePoint({ x: cx + x, y: cy + y }, { x: cx, y: cy }, rotation);

/** The opposite of `fromLocal`. */
export const toLocal = ({ cx, cy, rotation }: OrientedBox, point: Point): Point => {
  const { x, y } = rotatePoint(point, { x: cx, y: cy }, -rotation);
  return { x: x - cx, y: y - cy };
};

/** The handles a box shows, the rotate handle last. */
export function listHandles(box: OrientedBox, options: HandleOptions = {}): readonly PlacedHandle[] {
  const { scale = 1, rotatable = true, resizable = true, cornersOnly = false, rotateBelow = false } = options;
  const { width, height } = box;
  const handles: PlacedHandle[] = [];
  for (const name of resizable ? AROUND : []) {
    const { x, y } = directionOf(name);
    if ((x === 0 && (cornersOnly || width * scale < MIN_SIDE)) || (y === 0 && (cornersOnly || height * scale < MIN_SIDE))) continue;
    handles.push({ name, point: fromLocal(box, (x * width) / 2, (y * height) / 2) });
  }
  if (rotatable) handles.push({ name: "rotate", point: fromLocal(box, 0, (height / 2 + ROTATE_DISTANCE / scale) * (rotateBelow ? 1 : -1)) });
  return handles;
}

/**
 * The handle of a selection's box at a point, or `null`. The handles are a fixed size on screen, so it asks for the scale.
 *
 * `tolerance` (CSS pixels, default 5) is how far around a handle it is still hit. Into a small box they
 * reach less far, so there is always a place in its middle to move it by.
 */
export function hitTestHandle(box: OrientedBox, point: Point, options: HandleOptions & { readonly tolerance?: number } = {}): HandleName | null {
  const { scale = 1, tolerance = HANDLE_TOLERANCE } = options;
  const reach = (HANDLE_SIZE / 2 + tolerance) / scale;
  const at = toLocal(box, point);
  let found: HandleName | null = null;
  let nearest = Infinity;
  for (const { name, point: middle } of listHandles(box, options)) {
    const local = toLocal(box, middle);
    const dx = at.x - local.x;
    const dy = at.y - local.y;
    const distance = Math.hypot(dx, dy);
    const { x, y } = name === "rotate" ? { x: 0, y: 0 } : directionOf(name);
    const isNear = (delta: number, direction: number, side: number): boolean =>
      Math.abs(delta) <= (delta * direction < 0 ? Math.min(reach, side / 3) : reach);
    if (distance < nearest && isNear(dx, x, box.width) && isNear(dy, y, box.height)) {
      found = name;
      nearest = distance;
    }
  }
  return found;
}

/** The CSS cursor of a handle, on a box turned by `rotation`. */
export function getHandleCursor(handle: HandleName, rotation = 0): string {
  if (handle === "rotate") return "grab";
  const eighths = AROUND.indexOf(handle) + Math.round(normalizeAngle(rotation) / (Math.PI / 4));
  return `${CURSORS_AROUND[(eighths + 8) % 4]}-resize`;
}
