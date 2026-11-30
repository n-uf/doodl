/**
 * Planning a ping over several shapes: the order they play in and when each
 * one starts. Pure, so it is tested without a canvas.
 */

/** How several shapes play, see `PingOptions.timing`. */
export type PingTiming = "together" | "sequence" | "lead";

/** The order several shapes play in, see `PingOptions.order`. */
export type PingOrder = "reading" | "given";

/** Default gap (ms) between shapes in `"sequence"` timing. */
export const DEFAULT_PING_STAGGER_MS = 150;

/** Two shapes whose tops are within this many logical units share a line. */
const SAME_LINE_TOLERANCE = 6;

export interface PingTarget {
  id: string;
  bounds: { x: number; y: number; width: number; height: number };
}

export interface PlannedPing {
  id: string;
  /** Start offset (ms) from the call. */
  delay: number;
  /** Plays the quieter outline instead of the effect (`"lead"` timing). */
  quiet: boolean;
}

/**
 * Reading order by bounds: top to bottom, then left to right. Shapes whose
 * tops lie within a few units of the line's first shape share a line.
 */
export function readingOrder<T extends PingTarget>(targets: readonly T[]): T[] {
  const byTop = [...targets].sort((a, b) => a.bounds.y - b.bounds.y);
  const lines: T[][] = [];
  let anchor = Number.NEGATIVE_INFINITY;
  for (const target of byTop) {
    if (target.bounds.y - anchor > SAME_LINE_TOLERANCE) {
      lines.push([]);
      anchor = target.bounds.y;
    }
    lines[lines.length - 1]!.push(target);
  }
  return lines.flatMap((line) => line.sort((a, b) => a.bounds.x - b.bounds.x));
}

/** How long (ms) the held outline stays when reduced motion and no `duration`. */
export const REDUCED_MOTION_HOLD_MS = 1200;

/**
 * Whether to hold an outline instead of animating: the caller's choice, else
 * the `prefers-reduced-motion` media query where there is one.
 */
export function resolveReducedMotion(option: boolean | undefined): boolean {
  if (option !== undefined) return option;
  try {
    return (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  } catch {
    return false;
  }
}

export interface PlanPingOptions {
  /** Default `"together"`. */
  timing?: PingTiming;
  /** Gap in ms between shapes for `"sequence"` (default 150). */
  stagger?: number;
  /** Default `"reading"`; `"given"` keeps the order of `targets`. */
  order?: PingOrder;
  /**
   * Reduced motion: no stagger and no quiet version, every shape holds
   * together.
   */
  reducedMotion?: boolean;
}

/**
 * When each shape starts and whether it plays the quiet version.
 * - `"together"`: all start at 0.
 * - `"sequence"`: the nth starts at n * stagger.
 * - `"lead"`: the first plays the effect, the others the quiet outline, all at 0.
 */
export function planPing(
  targets: readonly PingTarget[],
  options: PlanPingOptions = {},
): PlannedPing[] {
  const timing = options.timing ?? "together";
  const stagger =
    options.stagger !== undefined &&
    Number.isFinite(options.stagger) &&
    options.stagger >= 0
      ? options.stagger
      : DEFAULT_PING_STAGGER_MS;
  const ordered =
    (options.order ?? "reading") === "given"
      ? [...targets]
      : readingOrder(targets);
  const calm = options.reducedMotion === true;
  return ordered.map((target, index) => ({
    id: target.id,
    delay: !calm && timing === "sequence" ? index * stagger : 0,
    quiet: !calm && timing === "lead" && index > 0,
  }));
}
