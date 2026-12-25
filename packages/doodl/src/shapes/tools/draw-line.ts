import type { LineShape, ToolContext, ToolGesture, ToolPointerEvent } from "../../contracts";
import { generateShapeId } from "../../kernel/ids";
import { snapAngle } from "../common/snap-angle";
import { createLine } from "../line";
import { dragGesture, MIN_DRAG } from "./gesture";

/** Draws a line from the press to the release. Shift turns it in steps of 15 degrees. */
export function drawLine(ctx: ToolContext, { point: start }: ToolPointerEvent, label: string, heads?: Pick<LineShape, "startHead" | "endHead">): ToolGesture {
  const id = generateShapeId();
  return dragGesture(ctx, label, ({ point, modifiers }) => {
    if (Math.hypot(point.x - start.x, point.y - start.y) * ctx.scale < MIN_DRAG) return null;
    return createLine({ id, start, end: modifiers.shift ? snapAngle(start, point) : point, ...heads, style: ctx.style });
  });
}
