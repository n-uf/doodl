import type { ToolDef } from "../../contracts";
import { defineTool } from "../../kernel/define";

/** Draws a line. */
export const lineTool: ToolDef<"line"> = /* @__PURE__ */ defineTool({
  id: "line",
  label: "Line",
  shortcut: "L",
  cursor: "line",
  shapeType: "line",
  adjustsSelection: true,
  begin: () => {
    throw new Error("v2 stub: implemented in Stage 1");
  },
});
