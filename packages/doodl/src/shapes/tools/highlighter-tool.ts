import type { ToolDef } from "../../contracts";
import { defineTool } from "../../kernel/define";

/** Draws by hand with a marker, `HIGHLIGHT_STYLE`. */
export const highlighterTool: ToolDef<"highlighter"> = /* @__PURE__ */ defineTool({
  id: "highlighter",
  label: "Highlighter",
  shortcut: "H",
  cursor: "highlighter",
  shapeType: "freehand",
  begin: () => {
    throw new Error("v2 stub: implemented in Stage 1");
  },
});
