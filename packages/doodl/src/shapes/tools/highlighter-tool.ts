import type { ToolDef } from "../../contracts";
import { HIGHLIGHTER_CURSOR } from "../../kernel/cursors";
import { defineTool } from "../../kernel/define";
import { HIGHLIGHT_STYLE } from "../../kernel/styles";
import { drawInk } from "./draw-ink";

/** Draws by hand with a marker, `HIGHLIGHT_STYLE`. */
export const highlighterTool: ToolDef<"highlighter"> = /* @__PURE__ */ defineTool({
  id: "highlighter",
  label: "Highlighter",
  shortcut: "H",
  cursor: HIGHLIGHTER_CURSOR,
  shapeType: "freehand",
  styleOverride: HIGHLIGHT_STYLE,
  // The marker fills what the pen goes around.
  begin: (ctx, event) => drawInk(ctx, event, { label: "Highlight", epsilon: 4, closed: true }),
});
