import type { TextEraseToolOptions, TextMarkupToolOptions, ToolDef } from "../contracts";

/** Marks the text the user selects. The id is `text-highlight`, `text-underline`, `text-strikeout` or `text-squiggly`, by `kind`. */
export const textMarkupTool: (options?: TextMarkupToolOptions) => ToolDef = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};

/** Takes the markup off the text the user selects. */
export const textEraseTool: (options?: TextEraseToolOptions) => ToolDef<"text-erase"> = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
