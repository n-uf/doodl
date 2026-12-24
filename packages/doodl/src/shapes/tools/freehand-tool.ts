import type { ToolDef } from "../../contracts";
import { defineTool } from "../../kernel/define";

/** Draws by hand. */
export const freehandTool: ToolDef<"freehand"> = /* @__PURE__ */ defineTool({
  id: "freehand",
  label: "Freehand",
  shortcut: "F",
  cursor: "freehand",
  shapeType: "freehand",
  begin: () => {
    throw new Error("v2 stub: implemented in Stage 1");
  },
});
