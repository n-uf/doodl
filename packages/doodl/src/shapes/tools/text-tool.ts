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
  begin: (ctx, { point }) => ({
    // (at the release: at the press the browser would take the focus away from the editor again)
    up() {
      ctx.editText(point);
      return "done";
    },
    cancel() {},
  }),
});
