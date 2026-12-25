/**
 * @n-uf/doodl-go/blocks
 *
 * The parts of the studio, for a layout of your own. They work on a `useStudioController()` and have the looks of
 * `styles.css`, which you import yourself. Nothing here knows of a PDF package.
 */

export { StudioProvider, useStudioContext } from "../headless/studio-controller";

export { ArrangeControls, type ArrangeControlsProps } from "./arrange-controls";
export { DataPanel, type DataPanelProps } from "./data-panel";
export { ToolIcon, type IconProps, type ToolIconProps } from "./icons";
export { computeLeaderGeometry, LeaderLine, type LeaderGeometryInput, type LeaderGeometryResult, type LeaderLineProps, type LeaderPoint, type LeaderRect } from "./leader-line";
export { MarginCard, type MarginCardProps } from "./margin-card";
export { MarginPeekBar, MarginRail, MARGINS_WIDTH, type MarginPeekBarProps, type MarginRailProps } from "./margin-rail";
export { MarginStream, type MarginOrder, type MarginStreamProps } from "./margin-stream";
export { MarkerLook, type MarkerLookProps } from "./marker-look";
export { computePopoverPosition, Popover, type PopoverPlacement, type PopoverPosition, type PopoverPositionInput, type PopoverProps, type PopoverRect } from "./popover";
export { PropertyStrip, type PropertyStripProps } from "./property-strip";
export { ShortcutsPanel, type ShortcutsPanelProps } from "./shortcuts-panel";
export { StudioBar, type StudioBarProps } from "./studio-bar";
export { TextDesk, type TextDeskProps } from "./text-desk";
export { ToastRegion, type ToastAction, type ToastItem, type ToastRegionProps, type ToastTone } from "./toast-region";
export { ToolRail, type ToolRailProps } from "./tool-rail";
