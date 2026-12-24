import type { ToolDef } from "../../contracts";
import { RECT_CURSOR } from "../../kernel/cursors";
import { defineTool } from "../../kernel/define";
import { generateShapeId } from "../../kernel/ids";
import { createRect } from "../rect";
import { dragBounds, dragGesture } from "./gesture";

/** Draws a rectangle. */
export const rectTool: ToolDef<"rect"> = /* @__PURE__ */ defineTool({
  id: "rect",
  label: "Rectangle",
  shortcut: "R",
  cursor: RECT_CURSOR,
  shapeType: "rect",
  adjustsSelection: true,
  begin(ctx, { point }) {
    const id = generateShapeId();
    return dragGesture(ctx, "Draw rectangle", (event) => {
      const bounds = dragBounds(ctx, point, event.point, event.modifiers);
      return bounds && createRect({ id, ...bounds, style: ctx.style });
    });
  },
});
