import type { ToolDef } from "../../contracts";
import { defineTool } from "../../kernel/define";

/** Draws a line with a head at its end. */
export const arrowTool: ToolDef<"arrow"> = /* @__PURE__ */ defineTool({
  id: "arrow",
  label: "Arrow",
  shortcut: "A",
  cursor: "arrow",
  shapeType: "line",
  adjustsSelection: true,
  begin: () => {
    throw new Error("v2 stub: implemented in Stage 1");
  },
});
