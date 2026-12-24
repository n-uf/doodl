/**
 * Tool configuration for Doodl (client-facing)
 */

import {
  ELLIPSE_CURSOR,
  HIGHLIGHT_CURSOR,
  INK,
  PEN_CURSOR,
  POLYGON_CURSOR,
  RECT_CURSOR,
  SELECT_CURSOR,
  TEXT_CURSOR,
  TEXT_HIGHLIGHT_CURSOR,
  TEXT_UNHIGHLIGHT_CURSOR,
} from "./cursors";
import { DEFAULT_TEXT_HIGHLIGHT_STYLE } from "./shapes/text-highlight/factory";
import type { ShapeStyle } from "./types/style";
import { HIGHLIGHT_STYLE } from "./types/style";

// =============================================================================
// TOOL TYPES
// =============================================================================

/**
 * Available drawing tools
 */
export type DrawTool =
  | "select" // Selection/manipulation mode
  | "rect" // Rectangle drawing
  | "ellipse" // Ellipse drawing
  | "polygon" // Polygon drawing
  | "freehand" // Freehand drawing
  | "highlight" // Highlight mode (freehand with preset style)
  | "text" // Text placement
  | "text-highlight" // DOM text highlighting
  | "text-unhighlight"; // DOM text unhighlight (eraser)

/**
 * The tools that draw on the canvas. Excludes `"select"` and the text-selection tools.
 * The `selectionAdjustingTools` option is a list of them.
 */
export type CanvasDrawTool =
  | "rect"
  | "ellipse"
  | "polygon"
  | "freehand"
  | "highlight"
  | "text";

/** Whether a tool works by selecting text in the text layer: the text highlighter's tools. */
export function selectsText(tool: DrawTool): boolean {
  return tool === "text-highlight" || tool === "text-unhighlight";
}

// =============================================================================
// TOOL CONFIGURATION
// =============================================================================

export { PEN_CURSOR } from "./cursors";

/**
 * Tool configuration (UI + runtime)
 */
export interface ToolConfig {
  /** Tool identifier */
  id: DrawTool;
  /** Display name */
  name: string;
  /** Keyboard shortcut */
  shortcut?: string;
  /** Tool icon (emoji or icon name) */
  icon: string;
  /**
   * The tool's cursor, a CSS value with the browser's own after the comma. The canvas shows it in
   * the colour in use (see `getToolCursor`); a value of your own here is shown as it is.
   */
  cursor: string;
  /** Style override (e.g., highlight uses HIGHLIGHT_STYLE) */
  styleOverride?: ShapeStyle;
}

/**
 * Tool configurations (single source of truth)
 */
export const TOOL_CONFIGS: Record<DrawTool, ToolConfig> = {
  select: {
    id: "select",
    name: "Select",
    shortcut: "V",
    icon: "cursor",
    cursor: SELECT_CURSOR,
  },
  rect: {
    id: "rect",
    name: "Rectangle",
    shortcut: "R",
    icon: "square",
    cursor: RECT_CURSOR,
  },
  ellipse: {
    id: "ellipse",
    name: "Ellipse",
    shortcut: "O",
    icon: "circle",
    cursor: ELLIPSE_CURSOR,
  },
  polygon: {
    id: "polygon",
    name: "Polygon",
    shortcut: "P",
    icon: "pentagon",
    cursor: POLYGON_CURSOR,
  },
  freehand: {
    id: "freehand",
    name: "Freehand",
    shortcut: "F",
    icon: "pencil",
    cursor: PEN_CURSOR,
  },
  highlight: {
    id: "highlight",
    name: "Highlight",
    shortcut: "H",
    icon: "marker",
    cursor: HIGHLIGHT_CURSOR,
    styleOverride: HIGHLIGHT_STYLE,
  },
  text: {
    id: "text",
    name: "Text",
    shortcut: "T",
    icon: "text",
    cursor: TEXT_CURSOR,
  },
  "text-highlight": {
    id: "text-highlight",
    name: "Text Highlight",
    shortcut: "M",
    icon: "marker",
    cursor: TEXT_HIGHLIGHT_CURSOR,
    styleOverride: DEFAULT_TEXT_HIGHLIGHT_STYLE,
  },
  "text-unhighlight": {
    id: "text-unhighlight",
    name: "Unhighlight Text",
    shortcut: "U",
    icon: "eraser",
    cursor: TEXT_UNHIGHLIGHT_CURSOR,
    // (not a spread: a bundler would keep all of this table for a host that uses no tool)
    styleOverride: /* @__PURE__ */ Object.assign({}, DEFAULT_TEXT_HIGHLIGHT_STYLE, {
      fill: "#ff6b6b", // Red-ish for eraser preview
      fillOpacity: 0.3,
    }),
  },
};

/**
 * Get tool config by ID
 */
export function getToolConfig(tool: DrawTool): ToolConfig {
  return TOOL_CONFIGS[tool];
}

// =============================================================================
// CURSORS
// =============================================================================

/**
 * The cursors a host wants in place of doodl's: CSS `cursor` values by tool, shown as they are (a
 * tool left out keeps doodl's), or `false` for the browser's own (the arrow, the crosshair, the
 * text cursor).
 */
export type ToolCursors = Partial<Record<DrawTool, string>> | false;

/**
 * The colour a new mark of this tool gets, as the tool's cursor shows it: the stroke, or the fill
 * where there is no stroke; the text's colour for Text; the marker's own for the tools with a
 * style of their own. Undefined for Select, and where the style has no colour.
 */
export function getToolColor(
  tool: DrawTool,
  style?: ShapeStyle,
  textStyle?: { color?: string }
): string | undefined {
  const { fill, stroke } = TOOL_CONFIGS[tool]?.styleOverride ?? style ?? {};
  // (new text with no colour of its own over a "none" fill is black)
  const colors = tool === "text" ? [textStyle?.color, fill, "#000"] : [stroke, fill];
  return tool === "select" ? undefined : colors.find((color) => color && color !== "none");
}

/**
 * A tool's cursor as a CSS `cursor` value: `TOOL_CONFIGS[tool].cursor` in `color` (any CSS colour;
 * not given: the tool's own, or blue). At most 32 px, with the browser's own cursor after the
 * comma, for where the image cannot show. A pure function: the canvas shows it by itself; call it
 * to show the same cursor on an element of your own. `cursors` is a host's own choice, the
 * `cursors` option of `createDoodl`.
 */
export function getToolCursor(tool: DrawTool, color = getToolColor(tool), cursors?: ToolCursors): string {
  const cursor = TOOL_CONFIGS[tool]?.cursor ?? "default";
  // (`false`: what is after the last space, the browser's own)
  if (cursors === false) return cursor.replace(/.* /, "");
  // The colour goes into the image's markup, and it may come from a saved file: only what a CSS
  // colour is written with is taken, so that no quote ends the attribute; anything else leaves the
  // ink. (`none`, or a word that names no colour, is taken: the shape is then empty, in its outline.)
  return (
    cursors?.[tool] ??
    cursor.replace(INK, (ink) =>
      color && /^[\w#%.,()/\s+-]+$/.test(color) ? encodeURIComponent(color) : ink
    )
  );
}

// =============================================================================
// TOOL → SHAPE MAPPING
// =============================================================================

/**
 * Maps tools to the shape type they create/modify
 *
 * null = tool doesn't create shapes (e.g., select)
 * Used to derive creation behavior from shape registry.
 */
export const TOOL_TARGET_SHAPE: Record<DrawTool, string | null> = {
  select: null, // Selection, not creation
  rect: "rect",
  ellipse: "ellipse",
  polygon: "polygon",
  freehand: "freehand",
  highlight: "freehand", // Creates freehand with highlight style
  text: "text",
  "text-highlight": "text-highlight",
  "text-unhighlight": "text-highlight", // Modifies text-highlight shapes
};

/**
 * Get the target shape type for a tool
 *
 * @param tool - The drawing tool
 * @returns Shape type string or null if tool doesn't target a shape
 */
export function getToolTargetShape(tool: DrawTool): string | null {
  return TOOL_TARGET_SHAPE[tool];
}
