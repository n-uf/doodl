/**
 * Default stroke icons for every annotation tool.
 *
 * Each icon is a render prop `({ active, size }) => <svg>` on a 24×24 viewBox,
 * drawn with `stroke="currentColor"` so it follows the toolbar's text color.
 * No size is fixed: the toolbar passes the size it renders at.
 */

import type { ReactNode } from "react";
import type { AnnotationToolId } from "./annotation-document";

/** State a toolbar passes to a render-prop icon. */
export interface ToolIconState {
  /** Whether the tool is the active one */
  active: boolean;
  /** Rendered icon size in pixels (width and height) */
  size: number;
}

/** Render-prop form of a toolbar icon. */
export type ToolIconRenderer = (state: ToolIconState) => ReactNode;

function strokeIcon(children: ReactNode, toolId: AnnotationToolId): ToolIconRenderer {
  const render: ToolIconRenderer = ({ size }) => (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      data-doodl-tool-icon={toolId}
    >
      {children}
    </svg>
  );
  return render;
}

/** Highlighter: the marker tip fills in while the tool is active. */
const highlighterIcon: ToolIconRenderer = ({ active, size }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
    data-doodl-tool-icon="highlighter"
    data-active={active ? "true" : undefined}
  >
    <path
      d="m9 11-6 6v3h9l3-3"
      fill={active ? "currentColor" : "none"}
      fillOpacity={active ? 0.35 : undefined}
    />
    <path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4" />
  </svg>
);

/** The letter the text markup icons have a line at. */
const LETTER = <path d="M7 15 11 4h2l4 11M8.5 11h7" />;

/**
 * Default icons for all built-in annotation tools.
 *
 * Use them as `ToolItem.icon` in a generic toolbar (`toToolItems()` does so by
 * default), or pick single icons for a custom UI.
 */
export const DRAW_TOOL_ICONS: Readonly<Record<AnnotationToolId, ToolIconRenderer>> =
  Object.freeze({
    select: strokeIcon(
      <>
        <path d="M4 4l7 16 2.5-6.5L20 11z" />
        <path d="m13.5 13.5 5 5" />
      </>,
      "select"
    ),
    rect: strokeIcon(
      <rect x="4" y="5" width="16" height="14" rx="2" />,
      "rect"
    ),
    ellipse: strokeIcon(<ellipse cx="12" cy="12" rx="9" ry="7" />, "ellipse"),
    polygon: strokeIcon(
      <path d="M12 3l9 6.5-3.5 10.5h-11L3 9.5z" />,
      "polygon"
    ),
    line: strokeIcon(<path d="M5 19 19 5" />, "line"),
    arrow: strokeIcon(
      <>
        <path d="M5 19 19 5" />
        <path d="M9 5h10v10" />
      </>,
      "arrow"
    ),
    freehand: strokeIcon(
      <>
        <path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z" />
        <path d="m15 5 4 4" />
      </>,
      "freehand"
    ),
    highlighter: highlighterIcon,
    text: strokeIcon(
      <>
        <path d="M5 6V4h14v2" />
        <path d="M12 4v16" />
        <path d="M9 20h6" />
      </>,
      "text"
    ),
    eraser: strokeIcon(
      <>
        <path d="m7 21-4.3-4.3a1 1 0 0 1 0-1.4l9.6-9.6a1 1 0 0 1 1.4 0l5.6 5.6a1 1 0 0 1 0 1.4L13 21" />
        <path d="M22 21H7" />
        <path d="m5 11 9 9" />
      </>,
      "eraser"
    ),
    "text-highlight": strokeIcon(
      <>
        <path d="M6 16 11 4h2l5 12" />
        <path d="M8 12h8" />
        <path d="M3 20h18" />
      </>,
      "text-highlight"
    ),
    "text-underline": strokeIcon(
      <>
        <path d="M7 4v6a5 5 0 0 0 10 0V4" />
        <path d="M5 20h14" />
      </>,
      "text-underline"
    ),
    "text-strikeout": strokeIcon(
      <>
        <path d="M16.5 7A4 4 0 0 0 13 4.5h-2A3.5 3.5 0 0 0 9.5 11" />
        <path d="M7.5 17a4 4 0 0 0 3.5 2.5h2a3.5 3.5 0 0 0 3-5.5" />
        <path d="M4 12h16" />
      </>,
      "text-strikeout"
    ),
    "text-squiggly": strokeIcon(
      <>
        {LETTER}
        <path d="M4 20q2-3 4 0t4 0 4 0 4 0" />
      </>,
      "text-squiggly"
    ),
    "text-erase": strokeIcon(
      <>
        {LETTER}
        <path d="m15 17 5 5M20 17l-5 5" />
      </>,
      "text-erase"
    ),
  });
