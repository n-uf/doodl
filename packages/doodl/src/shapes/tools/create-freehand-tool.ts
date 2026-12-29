import type { CursorDescriptor, Point, ShapeStyle, ToolContext, ToolDef, ToolGesture, ToolId, ToolPointerEvent } from "../../contracts";
import { FREEHAND_CURSOR } from "../../kernel/cursors";
import { createFreehand } from "../freehand";
import { drawInk } from "./draw-ink";
import { MIN_DRAG } from "./gesture";

export interface FreehandToolOptions {
  /** Default `"freehand"`. */
  readonly id?: ToolId;
  /** Default `"Freehand"`. */
  readonly label?: string;
  /** Default `"F"`. */
  readonly shortcut?: string;
  readonly cursor?: CursorDescriptor;
  readonly adjustsSelection?: boolean;
  readonly selectOnCommit?: boolean;
  /** Commit a 1-point dot when tapping without drag movement (ignored when `closed: true`; default `false`). */
  readonly dotOnTap?: boolean;
  /** The stroke goes back to where it began, and is filled (default `false`). */
  readonly closed?: boolean;
  /** How far a point may be off the line to be left out, in CSS pixels (default 1). */
  readonly epsilon?: number;
  readonly styleOverride?: ShapeStyle;
}

/** The same gesture, which leaves a dot, a stroke of one point, where the press did not move: `drawInk` leaves nothing then. */
function withDot(gesture: ToolGesture, ctx: ToolContext, { point: start, pointerType, pressure }: ToolPointerEvent): ToolGesture {
  let dragged = false;
  const checkMoved = (p: Point): void => {
    if (Math.hypot(p.x - start.x, p.y - start.y) * ctx.scale >= MIN_DRAG) dragged = true;
  };
  return {
    ...gesture,
    move(event) {
      for (const between of event.coalesced) checkMoved(between.point);
      checkMoved(event.point);
      gesture.move?.(event);
    },
    up(event) {
      checkMoved(event.point);
      const result = gesture.up(event);
      if (!dragged) {
        ctx.commit(
          createFreehand({
            points: [start],
            closed: false,
            ...(pointerType === "pen" && { pressures: [Math.round(pressure * 100) / 100] }),
            style: ctx.style,
          }),
          "Dot"
        );
      }
      return result;
    },
  };
}

/** A tool that draws by hand, for a pen of your own:a signature pad, a marker. Without options it is as `freehandTool`. */
export function createFreehandTool({
  id = "freehand",
  label = "Freehand",
  shortcut = "F",
  cursor = FREEHAND_CURSOR,
  dotOnTap = false,
  closed = false,
  epsilon = 1,
  ...rest
}: FreehandToolOptions = {}): ToolDef {
  return {
    ...rest,
    id,
    label,
    shortcut,
    cursor,
    shapeType: "freehand",
    begin: (ctx, event) => {
      const gesture = drawInk(ctx, event, { label: "Draw", epsilon, closed });
      return dotOnTap && !closed ? withDot(gesture, ctx, event) : gesture;
    },
  };
}
