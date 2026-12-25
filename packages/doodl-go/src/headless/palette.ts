/** Folio's inks, the sections of its tool rail, and the style each tool begins with. */
import { DEFAULT_STYLE, HIGHLIGHT_STYLE, type ShapeStyle } from "@n-uf/doodl";
import type { AnnotationToolId } from "@n-uf/doodl-react";
import type { DoodleGoMode, StudioPalettePreset, ToolSection } from "./types";

/** Inks to draw and write with. */
export const FOLIO_DRAWING_INKS = [
  { name: "Iron gall", value: "#1f2a38" },
  { name: "Blue pencil", value: "#2b5fa8" },
  { name: "Rubric", value: "#b3322b" },
  { name: "Verdigris", value: "#176650" },
  { name: "Sepia", value: "#7a5230" },
  { name: "Violet", value: "#6a4a9c" },
] as const;

/** Tints to mark text with. Chalk is warm stone rather than pure white so it stays visible under paper `multiply`. */
export const FOLIO_MARKUP_TINTS = [
  { name: "Marigold", value: "#f5c82e" },
  { name: "Rose", value: "#f08fa6" },
  { name: "Leaf", value: "#9ccb5a" },
  { name: "Sky", value: "#7cc0ea" },
  { name: "Apricot", value: "#f6a65b" },
  { name: "Chalk", value: "#c4bfb2" },
] as const;

/** The rail by mode: text markup first to read a PDF, shapes first to draw. All fifteen tools are in both. */
export const FOLIO_TOOL_SECTIONS: Readonly<Record<DoodleGoMode, readonly ToolSection[]>> = /* @__PURE__ */ (() => {
  const select: ToolSection = { id: "select", label: "Select", tools: ["select"] };
  const markup: ToolSection = {
    id: "markup",
    label: "Text markup",
    tools: ["text-highlight", "text-underline", "text-strikeout", "text-squiggly", "text-erase"],
  };
  const ink: ToolSection = { id: "ink", label: "Ink and notes", tools: ["text", "freehand", "highlighter", "eraser"] };
  const shapes: ToolSection = { id: "shapes", label: "Shapes", tools: ["rect", "ellipse", "polygon", "line", "arrow"] };
  return { pdf: [select, markup, ink, shapes], text: [select, shapes, ink, markup] };
})();

/**
 * The style a tool begins with. `"folio"` (default): archival inks. `"classic"`: the core's blue, and its yellow marker
 * for highlights.
 */
export function getDefaultToolStyle(tool: AnnotationToolId, preset: StudioPalettePreset = "folio"): ShapeStyle {
  const isMarker = tool === "text-highlight" || tool === "highlighter";
  if (preset === "classic") {
    return isMarker ? HIGHLIGHT_STYLE : tool.startsWith("text-") ? { ...DEFAULT_STYLE, fill: "none" } : DEFAULT_STYLE;
  }
  const [iron, blue, rubric, verdigris, , violet]: readonly string[] = FOLIO_DRAWING_INKS.map(({ value }) => value);
  if (isMarker) {
    const [marigold, , leaf] = FOLIO_MARKUP_TINTS;
    const [fill, fillOpacity] = tool === "highlighter" ? [leaf.value, 0.55] : [marigold.value, 0.75];
    return { fill, fillOpacity, stroke: "none", strokeWidth: 0, blendMode: "multiply" };
  }
  const draw = (stroke = blue, fill = "none", fillOpacity = 0.2, strokeWidth = 1.5): ShapeStyle => ({
    fill,
    fillOpacity,
    stroke,
    strokeWidth,
    strokeOpacity: 1,
    blendMode: "normal",
  });
  switch (tool) {
    case "ellipse":
    case "arrow":
    case "text-strikeout":
      return draw(rubric);
    case "polygon":
      return draw(verdigris, verdigris, 0.15);
    case "freehand":
      return draw(iron, "none", 0.2, 2);
    case "text-squiggly":
      return draw(violet);
    case "text":
      return draw("none", rubric, 1, 0);
    case "line":
    case "text-underline":
      return draw();
    default:
      return draw(blue, blue, 0.1);
  }
}
