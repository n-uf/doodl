import type { ToolDef } from "../../contracts";
import { defineTool } from "../../kernel/define";

/** Draws a rectangle. */
export const rectTool: ToolDef<"rect"> = /* @__PURE__ */ defineTool({
  id: "rect",
  label: "Rectangle",
  shortcut: "R",
  cursor: "rect",
  shapeType: "rect",
  adjustsSelection: true,
  begin: () => {
    throw new Error("v2 stub: implemented in Stage 1");
  },
});
