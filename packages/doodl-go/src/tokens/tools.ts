/**
 * Tool configuration tokens
 */

import { DEFAULT_STYLE, HIGHLIGHT_STYLE, type ShapeStyle } from "@n-uf/doodl";
import type { AnnotationToolId } from "@n-uf/doodl-react";

/** A tool of the studio's sidebar */
export interface StudioToolDef {
  id: AnnotationToolId;
  label: string;
  /** Its shortcut, where it has one */
  key?: string;
  /** SVG path data for the icon (24x24 viewBox) */
  icon: string;
}

/** A letter A, for the tools that draw a line at text */
const LETTER = "M6.5 15L11 3H13L17.5 15H15.4L14.3 12H9.7L8.6 15H6.5ZM10.4 10H13.6L12 5.6L10.4 10Z";

/**
 * Tool definitions with SVG icon paths (24x24 viewBox)
 */
export const TOOL_DEFINITIONS: StudioToolDef[] = [
  {
    id: "select",
    label: "SELECT",
    key: "V",
    // Arrow cursor pointing top-left
    icon: "M5 3L19 12L12 13L15 21L12 22L9 14L5 17V3Z",
  },
  {
    id: "rect",
    label: "RECT",
    key: "R",
    // Rectangle with rounded corners
    icon: "M4 6C4 4.9 4.9 4 6 4H18C19.1 4 20 4.9 20 6V18C20 19.1 19.1 20 18 20H6C4.9 20 4 19.1 4 18V6ZM6 6V18H18V6H6Z",
  },
  {
    id: "ellipse",
    label: "ELLIPSE",
    key: "O",
    // Circle/ellipse
    icon: "M12 4C16.4 4 20 7.6 20 12C20 16.4 16.4 20 12 20C7.6 20 4 16.4 4 12C4 7.6 7.6 4 12 4ZM12 6C8.7 6 6 8.7 6 12C6 15.3 8.7 18 12 18C15.3 18 18 15.3 18 12C18 8.7 15.3 6 12 6Z",
  },
  {
    id: "polygon",
    label: "POLY",
    key: "P",
    // Hexagon/polygon
    icon: "M12 2L21 7V17L12 22L3 17V7L12 2ZM12 4.5L5 8.5V15.5L12 19.5L19 15.5V8.5L12 4.5Z",
  },
  {
    id: "line",
    label: "LINE",
    key: "L",
    // A line from corner to corner
    icon: "M19.3 3.3L20.7 4.7L4.7 20.7L3.3 19.3L19.3 3.3Z",
  },
  {
    id: "arrow",
    label: "ARROW",
    key: "A",
    // The same line with a head
    icon: "M10 4H20V14H18V7.4L4.7 20.7L3.3 19.3L16.6 6H10V4Z",
  },
  {
    id: "freehand",
    label: "DRAW",
    key: "F",
    // Pencil/pen
    icon: "M3 17.25V21H6.75L17.81 9.94L14.06 6.19L3 17.25ZM20.71 7.04C21.1 6.65 21.1 6.02 20.71 5.63L18.37 3.29C17.98 2.9 17.35 2.9 16.96 3.29L15.13 5.12L18.88 8.87L20.71 7.04Z",
  },
  {
    id: "highlighter",
    label: "HIGHLIGHTER",
    key: "H",
    // A broad pen over a stroke
    icon: "M14 3L21 10L13 18H6V11L14 3ZM14 6L8 12V16H12L18 10L14 6ZM3 20H15V22H3V20Z",
  },
  {
    id: "text",
    label: "TEXT",
    key: "T",
    // Text cursor with T
    icon: "M5 4V7H10.5V19H13.5V7H19V4H5Z",
  },
  {
    id: "eraser",
    label: "ERASE SHAPES",
    key: "E",
    // Eraser
    icon: "M16.24 3.56L21.19 8.5C21.97 9.29 21.97 10.55 21.19 11.34L12 20.53C10.44 22.09 7.91 22.09 6.34 20.53L2.81 17C2.03 16.21 2.03 14.95 2.81 14.16L13.41 3.56C14.2 2.78 15.46 2.78 16.24 3.56ZM4.22 15.58L7.76 19.11C8.54 19.9 9.8 19.9 10.59 19.11L13 16.7L7.29 11L4.22 14.16C4.03 14.36 4.03 14.68 4.22 14.87V15.58Z",
  },
  {
    id: "text-highlight",
    label: "MARK",
    key: "M",
    // Highlighter marker
    icon: "M15.5 4L19 7.5L8.5 18H5V14.5L15.5 4ZM17.5 8L16 9.5L14.5 8L16 6.5L17.5 8ZM6.5 15L13.5 8L15 9.5L8 16.5L6.5 16.5V15ZM3 20H21V22H3V20Z",
  },
  {
    id: "text-underline",
    label: "UNDERLINE",
    icon: `${LETTER}M4 19H20V21H4V19Z`,
  },
  {
    id: "text-strikeout",
    label: "STRIKE OUT",
    icon: `${LETTER}M3 7H21V8.6H3V7Z`,
  },
  {
    id: "text-squiggly",
    label: "SQUIGGLY",
    icon: `${LETTER}M4 19Q6 16.5 8 19T12 19T16 19T20 19V21Q18 23.5 16 21T12 21T8 21T4 21V19Z`,
  },
  {
    id: "text-erase",
    label: "UNMARK",
    key: "U",
    icon: `${LETTER}M15 17L16.2 15.8L18.5 18.1L20.8 15.8L22 17L19.7 19.3L22 21.6L20.8 22.8L18.5 20.5L16.2 22.8L15 21.6L17.3 19.3L15 17Z`,
  },
];

/** The tool of each shortcut key */
export const TOOL_KEYMAP: Record<string, AnnotationToolId> = Object.fromEntries(
  TOOL_DEFINITIONS.flatMap(({ id, key }) => (key ? [[key.toLowerCase(), id]] : [])),
);

/** The style a tool begins with in the studio: a marker for highlights, a line for the other text markup */
export function getToolStyle(tool: string): ShapeStyle {
  if (tool === "text-highlight" || tool === "highlighter") return HIGHLIGHT_STYLE;
  if (tool.startsWith("text-")) return { ...DEFAULT_STYLE, fill: "none" };
  return DEFAULT_STYLE;
}

export const KEYBOARD_SHORTCUTS: Array<[string, string]> = [
  ["V", "Select & move"],
  ["R O P", "Shape tools"],
  ["L A", "Line, arrow"],
  ["F", "Freehand draw"],
  ["H", "Freehand marker"],
  ["T", "Add text"],
  ["E", "Erase shapes"],
  ["M", "Text marker"],
  ["U", "Erase marker"],
  ["⌫", "Delete selected"],
  ["⎋", "Cancel / deselect"],
  ["⌘Z", "Undo action"],
];

/** PDF-specific keyboard shortcuts */
export const PDF_KEYBOARD_SHORTCUTS: Array<[string, string]> = [
  ["←/→", "Prev/next page"],
  ["Home", "First page"],
  ["End", "Last page"],
];
