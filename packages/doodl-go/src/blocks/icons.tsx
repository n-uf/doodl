import type { AnnotationToolId } from "@n-uf/doodl-react";
import type { ReactElement, SVGProps } from "react";

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, "children"> {
  /** Override rendered width/height in pixels (defaults to 16). */
  readonly size?: number;
}

export interface ToolIconProps extends IconProps {
  readonly tool: AnnotationToolId;
}

// ---------------------------------------------------------------------------
// What icons are drawn with. Each icon calls them when it renders, so a bundle has only the icons it shows.
// ---------------------------------------------------------------------------

/** What shows the tool's colour: its line, or its fill. */
const INK = "dg-tool-ink";
const TINT = "dg-tool-tint";
/** A part that is filled, and has no line. */
const SOLID = { fill: "currentColor", stroke: "none" } as const;

const path = (d: string, className?: string): ReactElement => <path d={d} className={className} />;
const rect = (x: number, y: number, width: number, height: number, rx: number, className?: string): ReactElement => <rect x={x} y={y} width={width} height={height} rx={rx} className={className} />;
const circle = (cx: number, cy: number, r: number, look?: typeof SOLID): ReactElement => <circle cx={cx} cy={cy} r={r} {...look} />;

/** A string is a path in the icon's own colour. */
type Part = string | ReactElement;
const show = (part?: Part): ReactElement | undefined => (typeof part === "string" ? path(part) : part);

/** An icon of up to three parts, in paint order. */
const draw = ({ size = 16, className, ...rest }: IconProps, first: Part, second?: Part, third?: Part): ReactElement => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.5}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
    className={className ? `dg-icon ${className}` : "dg-icon"}
    {...rest}
  >
    {show(first)}
    {show(second)}
    {show(third)}
  </svg>
);

// =============================================================================
// ANNOTATION TOOL ICONS (all 15 AnnotationToolId values)
// =============================================================================

export const SelectToolIcon = (props: IconProps): ReactElement => draw(props, "M3 2.5 7 13.5l1.8-4.2L13 7.5z");
export const TextHighlightToolIcon = (props: IconProps): ReactElement => draw(props, rect(2, 10.5, 12, 3.5, 1, TINT), "M4.5 9.5 8 2.5l3.5 7M5.7 7.5h4.6");
export const TextUnderlineToolIcon = (props: IconProps): ReactElement => draw(props, "M4.5 2.5v5a3.5 3.5 0 0 0 7 0v-5", path("M3 13.5h10", INK));
export const TextStrikeoutToolIcon = (props: IconProps): ReactElement => draw(props, "M5 12.5 8 3l3 9.5", path("M2.5 8.5h11", INK));
export const TextSquigglyToolIcon = (props: IconProps): ReactElement => draw(props, "M4.5 9.5 8 2.5l3.5 7M5.7 7.5h4.6", path("M2.5 13q1.375-1.8 2.75 0t2.75 0 2.75 0 2.75 0", INK));
export const TextEraseToolIcon = (props: IconProps): ReactElement => draw(props, "M3.5 10.5 6.5 3l3 7.5M4.5 8.5h4M10.5 10l3.5 3.5M14 10l-3.5 3.5");
export const RectToolIcon = (props: IconProps): ReactElement => draw(props, rect(2.5, 3.5, 11, 9, 1.2, INK));
export const EllipseToolIcon = (props: IconProps): ReactElement => draw(props, <ellipse cx="8" cy="8" rx="5.5" ry="4.2" className={INK} />);
export const PolygonToolIcon = (props: IconProps): ReactElement => draw(props, path("M8 2.2 13.5 6.2 11.4 13H4.6L2.5 6.2z", INK));
export const LineToolIcon = (props: IconProps): ReactElement => draw(props, path("M3 13 13 3", INK));
export const ArrowToolIcon = (props: IconProps): ReactElement => draw(props, path("M3 13 13 3M7.5 3H13v5.5", INK));
export const TextToolIcon = (props: IconProps): ReactElement => draw(props, path("M3.5 4.2V3h9v1.2M8 3v10M6 13h4", INK));
export const FreehandToolIcon = (props: IconProps): ReactElement => draw(props, "M11.5 2.5a1.8 1.8 0 0 1 2.5 2.5L6.5 12.5 3 13.5l1-3.5z", path("M2.5 14h4.5", INK));
export const HighlighterToolIcon = (props: IconProps): ReactElement => draw(props, path("m6 7.5-3.5 3.5v2.5h5.5l2-2", TINT), "m14 7.5-3 3a1.4 1.4 0 0 1-2 0L5.5 7a1.4 1.4 0 0 1 0-2l3-3");
export const EraserToolIcon = (props: IconProps): ReactElement => draw(props, "m5 13.5-2.5-2.5a1 1 0 0 1 0-1.4l5.6-5.6a1 1 0 0 1 1.4 0l3.5 3.5a1 1 0 0 1 0 1.4L8.5 13.5H14M4 8.2l4.8 4.8");

const TOOL_ICON_MAP: Readonly<Record<AnnotationToolId, (props: IconProps) => ReactElement>> = {
  select: SelectToolIcon,
  "text-highlight": TextHighlightToolIcon,
  "text-underline": TextUnderlineToolIcon,
  "text-strikeout": TextStrikeoutToolIcon,
  "text-squiggly": TextSquigglyToolIcon,
  "text-erase": TextEraseToolIcon,
  rect: RectToolIcon,
  ellipse: EllipseToolIcon,
  polygon: PolygonToolIcon,
  line: LineToolIcon,
  arrow: ArrowToolIcon,
  text: TextToolIcon,
  freehand: FreehandToolIcon,
  highlighter: HighlighterToolIcon,
  eraser: EraserToolIcon,
};

export function ToolIcon({ tool, ...props }: ToolIconProps): ReactElement {
  const Component = TOOL_ICON_MAP[tool];
  return <Component {...props} />;
}

// =============================================================================
// STUDIO CHROME ICONS
// =============================================================================

export const UndoIcon = (props: IconProps): ReactElement => draw(props, "M5.5 4.5 2.5 7.5l3 3", "M2.5 7.5h7a3.5 3.5 0 1 1 0 7H8");
export const RedoIcon = (props: IconProps): ReactElement => draw(props, "m10.5 4.5 3 3-3 3", "M13.5 7.5h-7a3.5 3.5 0 1 0 0 7H8");
export const SearchIcon = (props: IconProps): ReactElement => draw(props, circle(7, 7, 4.5), "m10.5 10.5 3 3");
export const CloseIcon = (props: IconProps): ReactElement => draw(props, "m4 4 8 8M12 4l-8 8");
export const ChevronIcon = (props: IconProps): ReactElement => draw(props, "m6 3.5 4.5 4.5L6 12.5");
export const CopyIcon = (props: IconProps): ReactElement => draw(props, rect(5.5, 5.5, 8, 8, 1.2), "M10.5 5.5V3.7A1.2 1.2 0 0 0 9.3 2.5H3.7A1.2 1.2 0 0 0 2.5 3.7v5.6a1.2 1.2 0 0 0 1.2 1.2h1.8");
export const LocateIcon = (props: IconProps): ReactElement => draw(props, circle(8, 8, 4.5), circle(8, 8, 1), "M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2");
export const TrashIcon = (props: IconProps): ReactElement => draw(props, "M2.5 4.5h11M6 4.5V3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5M4.5 4.5l.6 8.5a1 1 0 0 0 1 .9h3.8a1 1 0 0 0 1-.9l.6-8.5");
export const MarginsIcon = (props: IconProps): ReactElement => draw(props, rect(2, 2.5, 12, 11, 1.5), "M10 2.5v11");
export const MoreIcon = (props: IconProps): ReactElement => draw(props, circle(3.5, 8, 1, SOLID), circle(8, 8, 1, SOLID), circle(12.5, 8, 1, SOLID));
export const ThemeSunIcon = (props: IconProps): ReactElement => draw(props, circle(8, 8, 3), "M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1");
export const ThemeMoonIcon = (props: IconProps): ReactElement => draw(props, "M12.5 9.8A5.2 5.2 0 1 1 6.2 3.5a4.2 4.2 0 0 0 6.3 6.3z");
export const ThemeAutoIcon = (props: IconProps): ReactElement => draw(props, circle(8, 8, 5.5), <path d="M8 2.5v11a5.5 5.5 0 0 0 0-11z" {...SOLID} />);
export const RailToggleIcon = (props: IconProps): ReactElement => draw(props, rect(2, 2.5, 12, 11, 1.5), "M6 2.5v11");
export const TouchIcon = (props: IconProps): ReactElement => draw(props, "M6.5 9V3.5a1.25 1.25 0 0 1 2.5 0V7", "M9 6.5a1.25 1.25 0 0 1 2.5 0v1a1.25 1.25 0 0 1 2 1v1.7a3.8 3.8 0 0 1-3.8 3.8H7.5a3.5 3.5 0 0 1-3.2-2.1L3.2 9.4a1.2 1.2 0 0 1 2-1.2L6.5 9");
export const UploadIcon = (props: IconProps): ReactElement => draw(props, "M8 10.5V2.5M5 5.5 8 2.5l3 3M2.5 11v1.5a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1V11");
export const DownloadIcon = (props: IconProps): ReactElement => draw(props, "M8 2.5v8M5 7.5l3 3 3-3M2.5 11v1.5a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1V11");
export const MarkerFxIcon = (props: IconProps): ReactElement => draw(props, "M2 8q1.5-2.5 3 0t3 0 3 0 3 0", "M2 12q1.5-2 3 0t3 0 3 0 3 0", "M2 4q1.5-2 3 0t3 0 3 0 3 0");
export const ArrangeFrontIcon = (props: IconProps): ReactElement => draw(props, rect(2, 2, 7, 7, 1), "M9 7h4a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V9");
export const ArrangeForwardIcon = (props: IconProps): ReactElement => draw(props, rect(2.5, 2.5, 7, 7, 1), "M6.5 12v1a1 1 0 0 0 1 1H13a1 1 0 0 0 1-1V7.5a1 1 0 0 0-1-1h-1");
export const ArrangeBackwardIcon = (props: IconProps): ReactElement => draw(props, rect(6.5, 6.5, 7, 7, 1), "M9.5 4V3a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v5.5a1 1 0 0 0 1 1h1");
export const ArrangeBackIcon = (props: IconProps): ReactElement => draw(props, rect(7, 7, 7, 7, 1), "M7 9H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v4");
export const RotateCcwIcon = (props: IconProps): ReactElement => draw(props, "M3 5.5V2.5M3 5.5h3", "M3.4 5.5A5.5 5.5 0 1 1 3 10");
export const RotateCwIcon = (props: IconProps): ReactElement => draw(props, "M13 5.5V2.5M13 5.5h-3", "M12.6 5.5A5.5 5.5 0 1 0 13 10");
export const CheckIcon = (props: IconProps): ReactElement => draw(props, "m3 8.5 3.2 3.2L13 4.5");
export const ExpandAllIcon = (props: IconProps): ReactElement => draw(props, "m4.5 6 3.5-3.5L11.5 6M4.5 10l3.5 3.5L11.5 10");
export const CollapseAllIcon = (props: IconProps): ReactElement => draw(props, "m4.5 3.5 3.5 3.5 3.5-3.5M4.5 12.5 8 9l3.5 3.5");
export const NoteIcon = (props: IconProps): ReactElement => draw(props, "M3 2.5h10a.5.5 0 0 1 .5.5v7.5L10.5 13.5H3a.5.5 0 0 1-.5-.5V3a.5.5 0 0 1 .5-.5z", "M10.5 13.5v-3h3");
