/**
 * The pure parts of "the text under the mark": which mark's text is shown, and how it reads. The React side is in
 * use-mark-text.ts.
 */

import type { ShapeEntry } from "./types";

/**
 * The mark that was just drawn, after the list of marks changed. A highlight or a rectangle is not selected by its own
 * tool, so the newest mark is followed until the user selects something else or it is deleted.
 *
 * `before` holds the ids of the previous list (`null`: nothing seen yet). `drawing` is true while a drawing tool is
 * active: marks that come back (an undone delete, a loaded file) or pieces the eraser leaves are not "just drawn".
 */
export function nextRecent(
  recent: ShapeEntry | null,
  before: ReadonlySet<string> | null,
  entries: readonly ShapeEntry[],
  drawing: boolean,
): ShapeEntry | null {
  if (before === null) return recent;
  const added = entries.find((e) => !before.has(e.shape.id));
  if (added && entries.length > before.size && drawing) return added;
  return recent ? (entries.find((e) => e.shape.id === recent.shape.id) ?? null) : null;
}

/** The selected mark, else the one just drawn. */
export function shownMark(selected: ShapeEntry | null, recent: ShapeEntry | null): ShapeEntry | null {
  return selected ?? recent;
}

/** One paragraph: every run of white space is one space. */
export function cleanText(content: string | undefined): string {
  return content?.replace(/\s+/g, " ").trim() ?? "";
}

export function countWords(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}
