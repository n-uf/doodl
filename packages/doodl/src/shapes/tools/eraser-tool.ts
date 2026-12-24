import type { Point, ShapeId, ToolDef, ToolPointerEvent } from "../../contracts";
import { resolveBehavior } from "../../kernel/behavior";
import { ERASER_CURSOR } from "../../kernel/cursors";
import { defineTool } from "../../kernel/define";

/** Half of the eraser's width, in CSS pixels. */
const RADIUS = 6;

/** Deletes every shape it sweeps over, as one undo step. */
export const eraserTool: ToolDef<"eraser"> = /* @__PURE__ */ defineTool({
  id: "eraser",
  label: "Eraser",
  shortcut: "E",
  cursor: ERASER_CURSOR,
  begin(ctx, event) {
    const { doc, pageId, measure } = ctx;
    const radius = RADIUS / ctx.scale;
    const hit = new Set<ShapeId>();
    let last = event.point;
    const sweep = (to: Point): void => {
      const steps = Math.max(Math.ceil(Math.hypot(to.x - last.x, to.y - last.y) / radius), 1);
      const from = last;
      last = to;
      for (const shape of doc.getPageSnapshot(pageId)) {
        if (hit.has(shape.id) || shape.hidden || shape.locked || !resolveBehavior(shape.behavior).deletable) continue;
        for (let i = 0; i <= steps; i++) {
          const point = { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps };
          if (!doc.schema.hitTest(shape, point, { tolerance: radius, measure }).hit) continue;
          hit.add(shape.id);
          break;
        }
      }
    };
    const follow = ({ point, coalesced }: ToolPointerEvent): void => {
      for (const between of coalesced) sweep(between.point);
      sweep(point);
    };
    const show = (): void => ctx.preview(hit.size ? { kind: "draw", hidesIds: [...hit] } : null);
    follow(event);
    show();
    return {
      move(next) {
        follow(next);
        show();
      },
      up(next) {
        follow(next);
        ctx.preview(null);
        if (hit.size) doc.transact("Erase", (tx) => hit.forEach((id) => tx.remove(id)), { origin: "user" });
        return "done";
      },
      cancel: () => ctx.preview(null),
    };
  },
});
