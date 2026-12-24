import type { ToolDef } from "../../contracts";
import { defineTool } from "../../kernel/define";

/** Draws a polygon, a point with each press. */
export const polygonTool: ToolDef<"polygon"> = /* @__PURE__ */ defineTool({
  id: "polygon",
  label: "Polygon",
  shortcut: "P",
  cursor: "polygon",
  shapeType: "polygon",
  adjustsSelection: true,
  begin: () => {
    throw new Error("v2 stub: implemented in Stage 1");
  },
});
