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

/** The space between the Shapes and the text (studio.css `.sbtext.on`). */
export const SPLIT_GAP = 14;

/** The least the Documents list may take when it has more: the height it always had, about six rows. */
export const DOCUMENTS_MIN = 228;
/** The Shapes section with its heading, a PDF's "on 2 pages", one group's heading and three rows. */
export const SHAPES_MIN = 29 + 22 + 32 + 3 * 38;

/**
 * The height of the Documents list with `rows` px of rows, of the `room` it shares with the sections below. It grows
 * until these would lose the Shapes' three rows or, in a sidebar that shows it (`text`), three lines of the text. It
 * does not ask what is marked, so the list never moves with the marks.
 */
export function documentsHeight({ rows, room, text }: { rows: number; room: number; text: boolean }): number {
  const below = SHAPES_MIN + (text ? SPLIT_GAP + textHeight(3) : 0);
  return Math.min(rows, Math.max(DOCUMENTS_MIN, Math.floor(room - below)));
}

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
 * Whether the sidebar has a place for the text at all: its heading and three lines beside the list's three rows. It is
 * a matter of heights alone, not of the text, so the text keeps its place from mark to mark.
 */
export const roomForText = (room: number, listMin: number): boolean => room >= listMin + textHeight(3);

/**
 * What the sidebar says of its place for the text: there is one, or there is none, or nothing (null: the last answer
 * stands) while it is shut or not laid out yet. `head` is the height of the Shapes heading, which has one as soon as the
 * sidebar is laid out: the room may be 0 px then, under a PDF's documents and pages, and that is an answer.
 */
export const placeForText = ({ open, head, room, listMin }: { open: boolean; head: number; room: number; listMin: number }): boolean | null =>
  open && head > 0 ? roomForText(room, listMin) : null;

/**
 * Both in full when they fit. Else the list comes first: the text gets what the list leaves, but at least its heading
 * and a third of the room (5 to 10 lines), and the list keeps three rows. Expanded, the text may take two thirds.
 * Without room for the text (`roomForText`) the list takes it all; the floating line shows the text then.
 */
export function splitSidebar({ room, list, listMin, text, expanded = false }: SplitInput): { list: number; text: number } {
  const space = Math.max(0, room);
  if (!roomForText(space, listMin)) return { list: space, text: 0 };

  let height = text;
  if (list + text > space) {
    const cap = TEXT_HEAD + clamp(space / 3, textHeight(5) - TEXT_HEAD, textHeight(10) - TEXT_HEAD);
    height = Math.min(text, Math.max(space - list, cap), space - listMin);
    if (expanded) height = Math.max(height, Math.min(text, (space * 2) / 3, space - listMin));
  }
  height = Math.floor(Math.min(height, space));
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
