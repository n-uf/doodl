import type { ToolDef } from "../../contracts";
import { defineTool } from "../../kernel/define";

/** Deletes every shape it sweeps over, as one undo step. */
export const eraserTool: ToolDef<"eraser"> = /* @__PURE__ */ defineTool({
  id: "eraser",
  label: "Eraser",
  shortcut: "E",
  cursor: "eraser",
  begin: () => {
    throw new Error("v2 stub: implemented in Stage 1");
  },
});
