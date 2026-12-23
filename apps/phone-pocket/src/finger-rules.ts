/**
 * What a browser does with one finger, as rules without a DOM: which way a drag may scroll (`touch-action`), what it
 * scrolls, and how a scroll runs on after the finger is lifted. finger.ts applies them to a mouse.
 *
 * Directions are the scroll's: `down` shows what is further down, which a finger does by moving up.
 */

/** A press that travels less than this is a tap (Chrome's touch slop, CSS px). */
export const SLOP = 8;

export type Axis = "x" | "y";

/** What `touch-action` leaves to the browser. */
export interface Pans {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
}

/** One element from the pressed one outwards; the last one is the page itself. */
export interface Layer<T = unknown> {
  target: T;
  /** The computed `touch-action`. */
  touchAction: string;
  /** `touch-action` does not apply to it (an inline box). */
  exempt?: boolean;
  /** Its overflow lets it scroll, whether or not there is anything to scroll now. */
  scrolls: Record<Axis, boolean>;
  /** Where it is, and how far it goes. */
  range: Record<Axis, { at: number; min: number; max: number }>;
  /** `overscroll-behavior` keeps a drag that it can't use from what is around it. */
  contains: Record<Axis, boolean>;
}

const ALL: Pans = { up: true, down: true, left: true, right: true };

function pansOf(touchAction: string): Pans {
  const words = touchAction.trim().split(/\s+/);
  const has = (...names: string[]) => names.some((n) => words.includes(n));
  if (!touchAction.trim() || has("auto", "manipulation")) return ALL;
  return { up: has("pan-y", "pan-up"), down: has("pan-y", "pan-down"), left: has("pan-x", "pan-left"), right: has("pan-x", "pan-right") };
}

/**
 * What a press may scroll: the `touch-action` of the pressed element and of everything around it up to the nearest
 * scroller, that one included. Further out it no longer counts: the scroller would do the panning.
 */
export function pansAt(layers: readonly Layer[]): Pans {
  const pans = { ...ALL };
  for (const layer of layers) {
    if (!layer.exempt) {
      const own = pansOf(layer.touchAction);
      for (const way of ["up", "down", "left", "right"] as const) pans[way] &&= own[way];
    }
    if (layer.scrolls.x || layer.scrolls.y) break;
  }
  return pans;
}

/** A drag much further along one axis than the other stays on it. */
const RAIL = 2;

/** The axes a drag of the finger by (dx, dy) scrolls, the main one first; none when the page keeps it. */
export function panAxes(dx: number, dy: number, pans: Pans): Axis[] {
  const may = { x: dx < 0 ? pans.right : pans.left, y: dy < 0 ? pans.down : pans.up };
  const [main, other]: [Axis, Axis] = Math.abs(dy) >= Math.abs(dx) ? ["y", "x"] : ["x", "y"];
  if (!may[main]) return [];
  const [long, short] = main === "y" ? [Math.abs(dy), Math.abs(dx)] : [Math.abs(dx), Math.abs(dy)];
  return may[other] && short > 0 && long <= RAIL * short ? [main, other] : [main];
}

/** Whether a layer can move that way now: `by` is the scroll's sign. */
const canMove = ({ scrolls, range }: Layer, axis: Axis, by: number): boolean =>
  scrolls[axis] && (by > 0 ? range[axis].at < range[axis].max - 0.5 : range[axis].at > range[axis].min + 0.5);

/**
 * The scroller a drag takes hold of: the nearest that can still move that way. One at its end hands the drag on to the
 * next one outward, unless it contains it. The drag then stays with its scroller until the finger is lifted, as a
 * browser's does. Null: the drag is the browser's, but nothing moves.
 */
export function scrollerFor<T>(layers: readonly Layer<T>[], axis: Axis, by: number): Layer<T> | null {
  for (const layer of layers) {
    if (canMove(layer, axis, by)) return layer;
    if (layer.scrolls[axis] && layer.contains[axis]) return null;
  }
  return null;
}

/** The finger at a moment (ms, CSS px). */
export interface Sample {
  t: number;
  x: number;
  y: number;
}

/** The part of a drag that tells its speed at the end, and how long a finger may rest before it has stopped. */
const LOOK_BACK_MS = 100;
const REST_MS = 60;
/** px per ms: slower is no fling, and faster is no faster. */
const SLOWEST = 0.1;
const FASTEST = 4;

/** The finger's speed (px per ms) when it is lifted at `now`; 0 on an axis where it had stopped. */
export function releaseSpeed(samples: readonly Sample[], now: number): Record<Axis, number> {
  const last = samples.at(-1);
  if (!last || now - last.t > REST_MS) return { x: 0, y: 0 };
  const first = samples.find((s) => last.t - s.t <= LOOK_BACK_MS) ?? last;
  const ms = Math.max(last.t - first.t, 1);
  const speed = (d: number) => {
    const v = d / ms;
    return Math.abs(v) < SLOWEST ? 0 : Math.sign(v) * Math.min(Math.abs(v), FASTEST);
  };
  return first === last ? { x: 0, y: 0 } : { x: speed(last.x - first.x), y: speed(last.y - first.y) };
}

/** A fling loses its speed evenly in proportion: after this many ms, 63 % of it. */
const FADE_MS = 325;
/** Under this speed (px per ms) it has stopped. */
const STILL = 0.02;

/** How far a fling that began at `speed` has come after `ms`. */
export const flingDistance = (speed: number, ms: number): number => speed * FADE_MS * (1 - Math.exp(-ms / FADE_MS));
/** When it has stopped. */
export const flingTime = (speed: number): number => (Math.abs(speed) <= STILL ? 0 : FADE_MS * Math.log(Math.abs(speed) / STILL));
