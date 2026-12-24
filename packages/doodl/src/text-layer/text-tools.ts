import type { ShapeStyle, TextEraseToolOptions, TextMarkupKind, TextMarkupToolOptions, ToolDef } from "../contracts";
import { TEXT_ERASE_CURSOR, TEXT_MARKUP_CURSOR } from "../kernel/cursors";
import { HIGHLIGHT_STYLE } from "../kernel/styles";

const LABELS: Readonly<Record<TextMarkupKind, string>> = {
  highlight: "Highlight text",
  underline: "Underline text",
  strikeout: "Strike out text",
  squiggly: "Squiggly underline",
};

/** A line on the text has the document's stroke, and no fill. */
const LINE_STYLE: ShapeStyle = { fill: "none", blendMode: "normal" };

/** Marks the text the user selects. The id is `text-highlight`, `text-underline`, `text-strikeout` or `text-squiggly`, by `kind`. */
export const textMarkupTool: (options?: TextMarkupToolOptions) => ToolDef = ({ kind = "highlight", style } = {}) => ({
  id: `text-${kind}`,
  label: LABELS[kind],
  cursor: TEXT_MARKUP_CURSOR,
  shapeType: "text-markup",
  styleOverride: { ...(kind === "highlight" ? HIGHLIGHT_STYLE : LINE_STYLE), ...style },
  textAction: { action: "markup", kind },
});

/** Takes the markup off the text the user selects. */
export const textEraseTool: (options?: TextEraseToolOptions) => ToolDef<"text-erase"> = ({ snap = "word" } = {}) => ({
  id: "text-erase",
  label: "Erase text markup",
  cursor: TEXT_ERASE_CURSOR,
  textAction: { action: "erase", snap },
});
