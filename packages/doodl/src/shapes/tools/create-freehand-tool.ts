import type { CursorDescriptor, ShapeStyle, ToolDef, ToolId } from "../../contracts";
import { FREEHAND_CURSOR } from "../../kernel/cursors";
import { drawInk } from "./draw-ink";

export interface FreehandToolOptions {
  /** Default `"freehand"`. */
  readonly id?: ToolId;
  /** Default `"Freehand"`. */
  readonly label?: string;
  /** Default `"F"`. */
  readonly shortcut?: string;
  readonly cursor?: CursorDescriptor;
  readonly adjustsSelection?: boolean;
  readonly selectOnCommit?: boolean;
  /** Commit a 1-point dot when tapping without drag movement (ignored when `closed: true`; default `false`). */
  readonly dotOnTap?: boolean;
  /** The stroke goes back to where it began, and is filled (default `false`). */
  readonly closed?: boolean;
  /** How far a point may be off the line to be left out, in CSS pixels (default 1). */
  readonly epsilon?: number;
  readonly styleOverride?: ShapeStyle;
}

/** A tool that draws by hand, for a pen of your own: a signature pad, a marker. Without options it is as `freehandTool`. */
export function createFreehandTool({
  id = "freehand",
  label = "Freehand",
  shortcut = "F",
  cursor = FREEHAND_CURSOR,
  dotOnTap = false,
  closed = false,
  epsilon = 1,
  ...rest
}: FreehandToolOptions = {}): ToolDef {
  return {
    ...rest,
    id,
    label,
    shortcut,
    cursor,
    shapeType: "freehand",
    begin: (ctx, event) => drawInk(ctx, event, { label: "Draw", epsilon, closed, dotOnTap }),
  };
}
