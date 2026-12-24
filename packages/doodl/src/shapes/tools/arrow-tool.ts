import type { ToolDef } from "../../contracts";
import { ARROW_CURSOR } from "../../kernel/cursors";
import { defineTool } from "../../kernel/define";
import { drawLine } from "./draw-line";

/** Draws a line with a head at its end. */
export const arrowTool: ToolDef<"arrow"> = /* @__PURE__ */ defineTool({
  id: "arrow",
  label: "Arrow",
  shortcut: "A",
  cursor: ARROW_CURSOR,
  shapeType: "line",
  adjustsSelection: true,
  begin: (ctx, event) => drawLine(ctx, event, "Draw arrow", { endHead: "arrow" }),
});
