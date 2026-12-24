import type { ToolDef } from "../../contracts";
import { defineTool } from "../../kernel/define";

/** Draws an ellipse. */
export const ellipseTool: ToolDef<"ellipse"> = /* @__PURE__ */ defineTool({
  id: "ellipse",
  label: "Ellipse",
  shortcut: "O",
  cursor: "ellipse",
  shapeType: "ellipse",
  adjustsSelection: true,
  begin: () => {
    throw new Error("v2 stub: implemented in Stage 1");
  },
});
