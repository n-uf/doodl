import type { FreehandShape, Point, ToolContext, ToolGesture, ToolPointerEvent } from "../../contracts";
import { generateShapeId } from "../../kernel/ids";
import { createFreehand } from "../freehand";
import { simplifyPath } from "../simplify-path";
import { MIN_DRAG } from "./gesture";

interface InkPoint extends Point {
  readonly pressure: number;
}

export interface InkOptions {
  readonly label: string;
  /** How far a point may be off the line to be left out, in CSS pixels. */
  readonly epsilon: number;
  readonly closed: boolean;
  /** A press that does not move leaves a dot, a stroke of one point. (Not where it is `closed`.) */
  readonly dotOnTap?: boolean;
}

/** A change of pressure that is kept, also on a straight line. */
const PRESSURE_STEP = 0.1;

/** Leaves out points the line and its width do without. */
function simplifyInk(points: readonly InkPoint[], epsilon: number): readonly InkPoint[] {
  const kept: InkPoint[] = [];
  let from = 0;
  points.forEach(({ pressure }, i) => {
    if (i < points.length - 1 && Math.abs(pressure - points[from]!.pressure) < PRESSURE_STEP) return;
    // (`simplifyPath` gives back the points it was given)
    kept.push(...(simplifyPath(points.slice(from, i + 1), epsilon) as readonly InkPoint[]).slice(kept.length && 1));
    from = i;
  });
  return kept;
}

/** Draws where the pointer goes. A pen's pressure is kept, with two decimals. */
export function drawInk(ctx: ToolContext, event: ToolPointerEvent, { label, epsilon, closed, dotOnTap }: InkOptions): ToolGesture {
  const id = generateShapeId();
  const isPen = event.pointerType === "pen";
  const points: InkPoint[] = [];
  const add = ({ x, y }: Point, pressure: number): void => {
    const last = points.at(-1);
    if (last && Math.hypot(x - last.x, y - last.y) * ctx.scale < MIN_DRAG) return;
    points.push({ x, y, pressure: isPen ? Math.round(pressure * 100) / 100 : 0 });
  };
  const make = (ink: readonly InkPoint[]): FreehandShape =>
    createFreehand({
      id,
      points: ink.map(({ x, y }) => ({ x, y })),
      closed,
      ...(isPen && { pressures: ink.map(({ pressure }) => pressure) }),
      style: ctx.style,
    });
  add(event.point, event.pressure);
  return {
    move({ point, pressure, coalesced }) {
      for (const between of coalesced) add(between.point, between.pressure);
      add(point, pressure);
      ctx.preview(points.length > 1 ? { kind: "draw", shapes: [make(points)] } : null);
    },
    up({ point }) {
      // (a pen that is lifted presses no more: the end is as wide as the ink before it)
      add(point, points.at(-1)!.pressure);
      ctx.preview(null);
      if (points.length > (closed ? 2 : dotOnTap ? 0 : 1)) ctx.commit(make(simplifyInk(points, epsilon / ctx.scale)), points[1] ? label : "Dot");
      return "done";
    },
    cancel: () => ctx.preview(null),
  };
}
