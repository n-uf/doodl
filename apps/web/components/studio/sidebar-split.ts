/**
 * How the open sidebar's Shapes section and its text under the mark share their height, and where the list scrolls to
 * keep the selected row in view. Pure; the measuring and the drawing are in sidebar-text.tsx.
 */

/** The text section (studio.css `.sbtext`): its heading, the padding of its panel, one line of text. */
export const TEXT_HEAD = 30;
export const TEXT_PAD = 19;
export const TEXT_LINE = 18.75;

/** The height of the text section with `lines` lines of text. */
export const textHeight = (lines: number): number => TEXT_HEAD + TEXT_PAD + lines * TEXT_LINE;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export interface SplitInput {
  /** The height the two sections share. */
  room: number;
  /** The Shapes section with its whole list. */
  list: number;
  /** The Shapes section with three rows, or all of them if there are fewer. */
  listMin: number;
  /** The text section with its whole text. */
  text: number;
  /** The person asked for more of the text. */
  expanded?: boolean;
}

/**
 * Both in full when they fit. Else the list comes first: the text gets what the list leaves, but at least its heading
 * and a third of the room (5 to 10 lines). In a short window the list keeps three rows and the text three lines while
 * there is room for both; below that the text keeps its heading and one line. Expanded, the text may take two thirds.
 */
export function splitSidebar({ room, list, listMin, text, expanded = false }: SplitInput): { list: number; text: number } {
  const space = Math.max(0, room);
  const textMin = Math.min(text, textHeight(3));
  const both = space >= listMin + textMin;

  let height = text;
  if (list + text > space) {
    const cap = TEXT_HEAD + clamp(space / 3, textHeight(5) - TEXT_HEAD, textHeight(10) - TEXT_HEAD);
    height = Math.min(text, Math.max(space - list, cap));
    height = both ? Math.min(height, space - listMin) : Math.max(space - listMin, Math.min(text, textHeight(1)));
    if (expanded) height = Math.max(height, Math.min(text, (space * 2) / 3, both ? space - listMin : space));
  }
  height = Math.floor(Math.min(height, space));
  // not even the heading fits: leave the room to the list
  if (height < TEXT_HEAD) height = 0;
  return { list: space - height, text: height };
}

export interface RevealInput {
  /** The row in the list's content. */
  rowTop: number;
  rowHeight: number;
  /** Where the list is scrolled to now. */
  scrollTop: number;
  /** The list's height, and the height of everything in it. */
  viewport: number;
  content: number;
  /** The soft edge a row has to stay clear of, where the list goes on. */
  fade: number;
}

/** The scroll position that shows the whole row with the least movement. */
export function revealScroll({ rowTop, rowHeight, scrollTop, viewport, content, fade }: RevealInput): number {
  const edge = clamp((viewport - rowHeight) / 2, 0, fade); // a list hardly taller than the row has no room for the edge
  const highest = rowTop - edge; // scrolled further down than this, the row is cut at the top
  const lowest = rowTop + rowHeight + edge - viewport; // less far than this, it is cut at the bottom
  const to = scrollTop > highest ? highest : scrollTop < lowest ? Math.min(lowest, highest) : scrollTop;
  return clamp(to, 0, Math.max(0, content - viewport));
}
