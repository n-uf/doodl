import type { AnnotationToolId } from "@n-uf/doodl-react";
import type { ReactElement, ReactNode, SVGProps } from "react";

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, "children"> {
  /** Override rendered width/height in pixels (defaults to 16). */
  readonly size?: number;
}

export interface ToolIconProps extends IconProps {
  readonly tool: AnnotationToolId;
}

function Svg({ size = 16, className, children, ...rest }: IconProps & { readonly children: ReactNode }): ReactElement {
  return (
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
      {children}
    </svg>
  );
}

// =============================================================================
// ANNOTATION TOOL ICONS (all 15 AnnotationToolId values)
// =============================================================================

export function SelectToolIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M3 2.5 7 13.5l1.8-4.2L13 7.5z" />
    </Svg>
  );
}

export function TextHighlightToolIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <rect x="2" y="10.5" width="12" height="3.5" rx="1" className="dg-tool-tint" />
      <path d="M4.5 9.5 8 2.5l3.5 7M5.7 7.5h4.6" />
    </Svg>
  );
}

export function TextUnderlineToolIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M4.5 2.5v5a3.5 3.5 0 0 0 7 0v-5" />
      <path d="M3 13.5h10" className="dg-tool-ink" />
    </Svg>
  );
}

export function TextStrikeoutToolIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M5 12.5 8 3l3 9.5" />
      <path d="M2.5 8.5h11" className="dg-tool-ink" />
    </Svg>
  );
}

export function TextSquigglyToolIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M4.5 9.5 8 2.5l3.5 7M5.7 7.5h4.6" />
      <path d="M2.5 13q1.375-1.8 2.75 0t2.75 0 2.75 0 2.75 0" className="dg-tool-ink" />
    </Svg>
  );
}

export function TextEraseToolIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M3.5 10.5 6.5 3l3 7.5M4.5 8.5h4M10.5 10l3.5 3.5M14 10l-3.5 3.5" />
    </Svg>
  );
}

export function RectToolIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <rect x="2.5" y="3.5" width="11" height="9" rx="1.2" className="dg-tool-ink" />
    </Svg>
  );
}

export function EllipseToolIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <ellipse cx="8" cy="8" rx="5.5" ry="4.2" className="dg-tool-ink" />
    </Svg>
  );
}

export function PolygonToolIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M8 2.2 13.5 6.2 11.4 13H4.6L2.5 6.2z" className="dg-tool-ink" />
    </Svg>
  );
}

export function LineToolIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M3 13 13 3" className="dg-tool-ink" />
    </Svg>
  );
}

export function ArrowToolIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M3 13 13 3M7.5 3H13v5.5" className="dg-tool-ink" />
    </Svg>
  );
}

export function TextToolIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M3.5 4.2V3h9v1.2M8 3v10M6 13h4" className="dg-tool-ink" />
    </Svg>
  );
}

export function FreehandToolIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M11.5 2.5a1.8 1.8 0 0 1 2.5 2.5L6.5 12.5 3 13.5l1-3.5z" />
      <path d="M2.5 14h4.5" className="dg-tool-ink" />
    </Svg>
  );
}

export function HighlighterToolIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="m6 7.5-3.5 3.5v2.5h5.5l2-2" className="dg-tool-tint" />
      <path d="m14 7.5-3 3a1.4 1.4 0 0 1-2 0L5.5 7a1.4 1.4 0 0 1 0-2l3-3" />
    </Svg>
  );
}

export function EraserToolIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="m5 13.5-2.5-2.5a1 1 0 0 1 0-1.4l5.6-5.6a1 1 0 0 1 1.4 0l3.5 3.5a1 1 0 0 1 0 1.4L8.5 13.5H14M4 8.2l4.8 4.8" />
    </Svg>
  );
}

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

export function UndoIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M5.5 4.5 2.5 7.5l3 3" />
      <path d="M2.5 7.5h7a3.5 3.5 0 1 1 0 7H8" />
    </Svg>
  );
}

export function RedoIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="m10.5 4.5 3 3-3 3" />
      <path d="M13.5 7.5h-7a3.5 3.5 0 1 0 0 7H8" />
    </Svg>
  );
}

export function SearchIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <circle cx="7" cy="7" r="4.5" />
      <path d="m10.5 10.5 3 3" />
    </Svg>
  );
}

export function CloseIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="m4 4 8 8M12 4l-8 8" />
    </Svg>
  );
}

export function ChevronIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="m6 3.5 4.5 4.5L6 12.5" />
    </Svg>
  );
}

export function CopyIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.2" />
      <path d="M10.5 5.5V3.7A1.2 1.2 0 0 0 9.3 2.5H3.7A1.2 1.2 0 0 0 2.5 3.7v5.6a1.2 1.2 0 0 0 1.2 1.2h1.8" />
    </Svg>
  );
}

export function LocateIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <circle cx="8" cy="8" r="4.5" />
      <circle cx="8" cy="8" r="1" />
      <path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2" />
    </Svg>
  );
}

export function TrashIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M2.5 4.5h11M6 4.5V3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5M4.5 4.5l.6 8.5a1 1 0 0 0 1 .9h3.8a1 1 0 0 0 1-.9l.6-8.5" />
    </Svg>
  );
}

export function MarginsIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
      <path d="M10 2.5v11" />
    </Svg>
  );
}

export function MoreIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <circle cx="3.5" cy="8" r="1" fill="currentColor" stroke="none" />
      <circle cx="8" cy="8" r="1" fill="currentColor" stroke="none" />
      <circle cx="12.5" cy="8" r="1" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function ThemeSunIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <circle cx="8" cy="8" r="3" />
      <path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1" />
    </Svg>
  );
}

export function ThemeMoonIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M12.5 9.8A5.2 5.2 0 1 1 6.2 3.5a4.2 4.2 0 0 0 6.3 6.3z" />
    </Svg>
  );
}

export function ThemeAutoIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 2.5v11a5.5 5.5 0 0 0 0-11z" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function RailToggleIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
      <path d="M6 2.5v11" />
    </Svg>
  );
}

export function TouchIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M6.5 9V3.5a1.25 1.25 0 0 1 2.5 0V7" />
      <path d="M9 6.5a1.25 1.25 0 0 1 2.5 0v1a1.25 1.25 0 0 1 2 1v1.7a3.8 3.8 0 0 1-3.8 3.8H7.5a3.5 3.5 0 0 1-3.2-2.1L3.2 9.4a1.2 1.2 0 0 1 2-1.2L6.5 9" />
    </Svg>
  );
}

export function UploadIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M8 10.5V2.5M5 5.5 8 2.5l3 3M2.5 11v1.5a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1V11" />
    </Svg>
  );
}

export function DownloadIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M8 2.5v8M5 7.5l3 3 3-3M2.5 11v1.5a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1V11" />
    </Svg>
  );
}

export function MarkerFxIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M2 8q1.5-2.5 3 0t3 0 3 0 3 0" />
      <path d="M2 12q1.5-2 3 0t3 0 3 0 3 0" />
      <path d="M2 4q1.5-2 3 0t3 0 3 0 3 0" />
    </Svg>
  );
}

export function ArrangeFrontIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <rect x="2" y="2" width="7" height="7" rx="1" />
      <path d="M9 7h4a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V9" />
    </Svg>
  );
}

export function ArrangeForwardIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <rect x="2.5" y="2.5" width="7" height="7" rx="1" />
      <path d="M6.5 12v1a1 1 0 0 0 1 1H13a1 1 0 0 0 1-1V7.5a1 1 0 0 0-1-1h-1" />
    </Svg>
  );
}

export function ArrangeBackwardIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <rect x="6.5" y="6.5" width="7" height="7" rx="1" />
      <path d="M9.5 4V3a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v5.5a1 1 0 0 0 1 1h1" />
    </Svg>
  );
}

export function ArrangeBackIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <rect x="7" y="7" width="7" height="7" rx="1" />
      <path d="M7 9H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v4" />
    </Svg>
  );
}

export function RotateCcwIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M3 5.5V2.5M3 5.5h3" />
      <path d="M3.4 5.5A5.5 5.5 0 1 1 3 10" />
    </Svg>
  );
}

export function RotateCwIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M13 5.5V2.5M13 5.5h-3" />
      <path d="M12.6 5.5A5.5 5.5 0 1 0 13 10" />
    </Svg>
  );
}

export function CheckIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="m3 8.5 3.2 3.2L13 4.5" />
    </Svg>
  );
}

export function ExpandAllIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="m4.5 6 3.5-3.5L11.5 6M4.5 10l3.5 3.5L11.5 10" />
    </Svg>
  );
}

export function CollapseAllIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="m4.5 3.5 3.5 3.5 3.5-3.5M4.5 12.5 8 9l3.5 3.5" />
    </Svg>
  );
}

export function NoteIcon(props: IconProps): ReactElement {
  return (
    <Svg {...props}>
      <path d="M3 2.5h10a.5.5 0 0 1 .5.5v7.5L10.5 13.5H3a.5.5 0 0 1-.5-.5V3a.5.5 0 0 1 .5-.5z" />
      <path d="M10.5 13.5v-3h3" />
    </Svg>
  );
}
