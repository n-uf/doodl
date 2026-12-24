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

interface Box extends AnchorRect {
  height: number;
}

/** Where a length `at` along a side that was `was` long is now that the side is `now` long: in proportion inside, and as far outside as it was. */
const alongWidth = (at: number, was: number, now: number): number => (was > 0 && at > 0 ? (at < was ? (at * now) / was : now + at - was) : at);

/** The same for a height. A block grows and shrinks between its edges (text that wraps, a section that opens), so what is near an edge stays by it. */
const alongHeight = (at: number, was: number, now: number): number => (at <= was / 2 ? Math.min(at, now) : at > was ? now + at - was : Math.max(0, now - (was - at)));

/**
 * The box of a drawing that reaches over several blocks, now: its top left corner keeps to the first block, and its bottom
 * right corner to the last one (`endTarget`), so it grows and shrinks with what opens and closes between them.
 *
 * `marks` is the box of the shapes in px of the first block. `start` and `end` are the two blocks, as recorded (in one space)
 * and as they are now (in another). `closed`: what is given for the last block is what is left of the section it is in, so the
 * corner is at its lower edge. The result is in px of the first block as it is now. Undefined: the corners have changed
 * sides (the blocks are in another order now), so there is no such box.
 */
export function spanBox(marks: Box, start: { was: Box; now: Box }, end: { was: Box; now: Box; closed?: boolean }): Box | undefined {
  const left = alongWidth(marks.x, start.was.width, start.now.width);
  const top = alongHeight(marks.y, start.was.height, start.now.height);
  const inEnd = { x: start.was.x + marks.x + marks.width - end.was.x, y: start.was.y + marks.y + marks.height - end.was.y };
  const right = end.now.x + alongWidth(inEnd.x, end.was.width, end.now.width) - start.now.x;
  const bottom = end.now.y + (end.closed ? end.now.height : alongHeight(inEnd.y, end.was.height, end.now.height)) - start.now.y;
  const [width, height] = [right - left, bottom - top];
  return width >= 1 && height >= 1 ? { x: left, y: top, width, height } : undefined;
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
