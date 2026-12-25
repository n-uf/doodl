import type { ToolDef } from "../../contracts";
import { ELLIPSE_CURSOR } from "../../kernel/cursors";
import { defineTool } from "../../kernel/define";
import { generateShapeId } from "../../kernel/ids";
import { createEllipse } from "../ellipse";
import { dragBounds, dragGesture } from "./gesture";

/** Draws an ellipse. */
export const ellipseTool: ToolDef<"ellipse"> = /* @__PURE__ */ defineTool({
  id: "ellipse",
  label: "Ellipse",
  shortcut: "O",
  cursor: ELLIPSE_CURSOR,
  shapeType: "ellipse",
  adjustsSelection: true,
  begin(ctx, { point }) {
    const id = generateShapeId();
    return dragGesture(ctx, "Draw ellipse", (event) => {
      const bounds = dragBounds(ctx, point, event.point, event.modifiers);
      if (!bounds) return null;
      const rx = bounds.width / 2;
      const ry = bounds.height / 2;
      return createEllipse({ id, cx: bounds.x + rx, cy: bounds.y + ry, rx, ry, style: ctx.style });
    });
  },
});
