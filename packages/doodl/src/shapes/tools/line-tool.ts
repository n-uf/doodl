import type { ToolDef } from "../../contracts";
import { LINE_CURSOR } from "../../kernel/cursors";
import { defineTool } from "../../kernel/define";
import { drawLine } from "./draw-line";

/** Draws a line. */
export const lineTool: ToolDef<"line"> = /* @__PURE__ */ defineTool({
  id: "line",
  label: "Line",
  shortcut: "L",
  cursor: LINE_CURSOR,
  shapeType: "line",
  adjustsSelection: true,
  begin: (ctx, event) => drawLine(ctx, event, "Draw line"),
});
