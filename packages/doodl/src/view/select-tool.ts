import type { SelectToolOptions, ToolDef } from "../contracts";

/** The tool that selects, moves, resizes and turns. */
export const selectTool: (options?: SelectToolOptions) => ToolDef<"select"> = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
