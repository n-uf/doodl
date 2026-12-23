/**
 * Which saved drawing the marks on a document belong to. Plain state, no React (use-saved-drawings.ts drives it).
 *
 * Marks are saved only into the drawing that is open, and only while its document is shown. Marks that are in no saved
 * drawing are never thrown away when a drawing opens on their document: they are set aside, one lot per document, and
 * come back when the visitor chooses the document itself.
 */

import type { PlacedShape } from "@/lib/drawings";

export interface OpenDrawing {
  id: string;
  /** the drawing's name when it was opened or saved */
  name: string;
  /** `documentKey` of its document */
  key: string;
  /** its `updatedAt` as last read or written here */
  seen: number;
}

/** Equal for the same marks on the same pages. */
const textOf = (marks: readonly PlacedShape[]) => JSON.stringify(marks.map(({ page, shape }) => [page ?? 0, shape]));

export interface DrawingSession {
  open: () => OpenDrawing | null;
  /** The marks now on the page are that drawing: just opened, just saved, or just written by an edit. */
  follow: (drawing: OpenDrawing, marks: readonly PlacedShape[]) => void;
  /** Edits no longer go into the open drawing. Its marks stay on the page, and count as saved until they change. */
  leave: () => void;
  /** As `leave`, for a drawing that could not take the marks: they are nowhere else now. */
  drop: () => void;
  /** The open drawing, when the marks on that document are an edit of it that is not written yet. */
  toWrite: (key: string, marks: readonly PlacedShape[]) => OpenDrawing | null;
  /** Before `next` replaces the marks on a document: sets them aside unless they are saved. True when it did. */
  setAside: (key: string, marks: readonly PlacedShape[], next: readonly PlacedShape[], isSaved: (id: string) => boolean) => boolean;
  hasAside: (key: string) => boolean;
  /** The marks set aside on a document, with those on the page when they too are in no drawing. */
  takeBack: (key: string, marks: readonly PlacedShape[], isSaved: (id: string) => boolean) => PlacedShape[];
}

export function createDrawingSession(): DrawingSession {
  let open: OpenDrawing | null = null;
  /** per document: the marks last opened, saved or written there, and the drawing that has them */
  const saved = new Map<string, { id: string; text: string }>();
  const aside = new Map<string, PlacedShape[]>();

  const unsaved = (key: string, marks: readonly PlacedShape[], isSaved: (id: string) => boolean) => {
    const last = saved.get(key);
    return marks.length > 0 && !(last && last.text === textOf(marks) && isSaved(last.id));
  };
  /** A mark that is in both lots is kept as the first has it. */
  const together = (first: readonly PlacedShape[], second: readonly PlacedShape[]) => {
    const has = new Set(first.map((mark) => mark.shape.id));
    return [...first, ...second.filter((mark) => !has.has(mark.shape.id))];
  };

  return {
    open: () => open,
    follow: (drawing, marks) => {
      open = drawing;
      saved.set(drawing.key, { id: drawing.id, text: textOf(marks) });
    },
    leave: () => {
      open = null;
    },
    drop: () => {
      if (open) saved.delete(open.key);
      open = null;
    },
    toWrite: (key, marks) => (open?.key === key && saved.get(key)?.text !== textOf(marks) ? open : null),
    setAside: (key, marks, next, isSaved) => {
      if (!unsaved(key, marks, isSaved) || textOf(marks) === textOf(next)) return false;
      aside.set(key, together(marks, aside.get(key) ?? []));
      return true;
    },
    hasAside: (key) => aside.has(key),
    takeBack: (key, marks, isSaved) => {
      const back = together(unsaved(key, marks, isSaved) ? marks : [], aside.get(key) ?? []);
      aside.delete(key);
      saved.delete(key);
      return back;
    },
  };
}
