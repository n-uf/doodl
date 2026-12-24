import type { ToolDef } from "../../contracts";
import { defineTool } from "../../kernel/define";
import { drawInk } from "./draw-ink";

/** Draws by hand. */
export const freehandTool: ToolDef<"freehand"> = /* @__PURE__ */ defineTool({
  id: "freehand",
  label: "Freehand",
  shortcut: "F",
  cursor: "freehand",
  shapeType: "freehand",
  begin: (ctx, event) => drawInk(ctx, event, { label: "Draw", epsilon: 1, closed: false }),
});
