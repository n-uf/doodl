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

export function wordsLabel(n: number): string {
  return `${n} ${n === 1 ? "word" : "words"}`;
}

/** An opened text stays open only while its line is there: it does not come back opened. */
export function keepOpen(open: boolean, line: boolean): boolean {
  return open && line;
}

/**
 * The text rows of the phone's bottom panel: the line, the opened text above it, and whether the show / hide button can
 * be pressed. Closed, a mark without text has no line. Opened, the panel stays for any mark, so that stepping through
 * them never gets stuck. The button follows the mark alone, so a hidden line can always be shown again.
 */
export function phoneRows(
  { hasMark, hasText }: { hasMark: boolean; hasText: boolean },
  showText: boolean,
  open: boolean,
): { line: boolean; full: boolean; toggle: boolean } {
  const full = keepOpen(open, showText && hasMark);
  return { line: full || (showText && hasText), full, toggle: full || hasText };
}

/** The stored studio preferences (raw JSON) as an object; anything unreadable counts as none. */
function parsePrefs(raw: string | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    const p: unknown = JSON.parse(raw);
    return typeof p === "object" && p !== null && !Array.isArray(p) ? (p as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** The preferences to store: the old ones with `patch` over them. */
export function mergePrefs(raw: string | null, patch: Record<string, unknown>): string {
  return JSON.stringify({ ...parsePrefs(raw), ...patch });
}

/** The phone panel's "show text" choice. Shown unless it was turned off. */
export function readShowText(raw: string | null): boolean {
  return parsePrefs(raw).showText !== false;
}
