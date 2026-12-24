import type { ToolDef } from "../../contracts";
import { defineTool } from "../../kernel/define";

/** Places a text. */
export const textTool: ToolDef<"text"> = /* @__PURE__ */ defineTool({
  id: "text",
  label: "Text",
  shortcut: "T",
  cursor: "text",
  shapeType: "text",
  adjustsSelection: true,
  begin: () => {
    throw new Error("v2 stub: implemented in Stage 1");
  },
});
