/**
 * Projection between viewport px and anchor px.
 *
 * A note's shapes are stored in anchor px: the origin is the top-left of the
 * anchor element's box, at the scale of the page when the note was made. When
 * the page is shown again, the anchor may have a different width (a narrower
 * window, a reflow), so the shapes are drawn at the anchor's current top-left
 * and scaled uniformly by `current anchor width / recorded box width`, clamped
 * so a very different layout never blows a mark up or shrinks it away.
 *
 * "Viewport px" here means any space the caller measures the anchor's current
 * rectangle in (client px for viewport-fixed notes, document px for
 * document-placed notes): the result is in the same space as the rectangle.
 */

export const MIN_SCALE = 0.5;
export const MAX_SCALE = 2;

/** The viewport width that splits narrow layouts from wide ones. */
export const VIEWPORT_BREAKPOINT = 640;

export interface Point {
  x: number;
  y: number;
}

/** The anchor's current rectangle; only its top-left is used for positioning. */
export interface AnchorRect {
  x: number;
  y: number;
  width: number;
}

export function clampScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1;
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
}

/**
 * The uniform scale for a note: current anchor width / recorded box width,
 * clamped to 0.5-2. Falls back to 1 when either width is not a positive number.
 */
export function anchorScale(currentWidth: number, recordedWidth: number): number {
  if (!(currentWidth > 0) || !(recordedWidth > 0)) return 1;
  return clampScale(currentWidth / recordedWidth);
}

/** A point in anchor px to a point in the anchor's current space. */
export function anchorToViewport(point: Point, anchor: AnchorRect, scale: number): Point {
  return { x: anchor.x + point.x * scale, y: anchor.y + point.y * scale };
}

/** A point in the anchor's current space to a point in anchor px. */
export function viewportToAnchor(point: Point, anchor: AnchorRect, scale: number): Point {
  return { x: (point.x - anchor.x) / scale, y: (point.y - anchor.y) / scale };
}

/**
 * True when the viewport now falls on the other side of the breakpoint
 * (640 px) from the one the note was drawn in, so the note should carry a
 * "drawn at <width> px" tag.
 */
export function crossesBreakpoint(
  recordedViewportWidth: number,
  currentViewportWidth: number,
  breakpoint: number = VIEWPORT_BREAKPOINT,
): boolean {
  return recordedViewportWidth < breakpoint !== currentViewportWidth < breakpoint;
}
