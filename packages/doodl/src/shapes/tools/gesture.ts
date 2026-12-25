import type { BaseShape, Bounds, DrawModifiers, Point, ToolContext, ToolGesture, ToolPointerEvent } from "../../contracts";

/** The smallest shape a drag makes, in CSS pixels: less is a click that slipped. */
export const MIN_DRAG = 2;

/** Adds a drawn shape. The view selects it in the same transaction, as the tool says with `adjustsSelection`. */
export function commitDrawn(ctx: ToolContext, shape: BaseShape | null, label: string): void {
  ctx.preview(null);
  if (shape) ctx.commit(shape, label);
}

/** A press, a drag and a release that make one shape. `make` gives the shape for where the pointer is; `null`: too small. */
export function dragGesture(ctx: ToolContext, label: string, make: (event: ToolPointerEvent) => BaseShape | null): ToolGesture {
  return {
    move(event) {
      const shape = make(event);
      ctx.preview(shape && { kind: "draw", shapes: [shape] });
    },
    up(event) {
      commitDrawn(ctx, make(event), label);
      return "done";
    },
    cancel: () => ctx.preview(null),
  };
}

/** The box a drag spans. Shift makes it a square, Alt lets it grow from its middle. `null`: too small. */
export function dragBounds(ctx: ToolContext, start: Point, end: Point, { shift, alt }: DrawModifiers): Bounds | null {
  let dx = end.x - start.x;
  let dy = end.y - start.y;
  if (shift) {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    dx = dx < 0 ? -side : side;
    dy = dy < 0 ? -side : side;
  }
  const x = alt ? start.x - Math.abs(dx) : Math.min(start.x, start.x + dx);
  const y = alt ? start.y - Math.abs(dy) : Math.min(start.y, start.y + dy);
  const width = Math.abs(dx) * (alt ? 2 : 1);
  const height = Math.abs(dy) * (alt ? 2 : 1);
  return Math.min(width, height) * ctx.scale < MIN_DRAG ? null : { x, y, width, height };
}
