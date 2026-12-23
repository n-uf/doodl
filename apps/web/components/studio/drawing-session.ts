/**
 * Which saved drawing the marks on a document belong to. Plain state, no React (use-saved-drawings.ts drives it).
 *
 * Each document has at most one open drawing, and the marks on it are saved into that one, also while another document is
 * on screen. Marks that are in no saved drawing are never thrown away when a drawing opens on their document: they are
 * set aside, one lot per document, and come back when the visitor chooses the document itself, which closes the drawing.
 */

import type { PlacedShape } from "@/lib/drawings";

export interface OpenDrawing {
  id: string;
  name: string;
  /** its `updatedAt` as last read or written here */
  seen: number;
}

/** Equal for the same marks on the same pages. */
const textOf = (marks: readonly PlacedShape[]) => JSON.stringify(marks.map(({ page, shape }) => [page ?? 0, shape]));

/** `key` is always the `documentKey` of the document meant. */
export interface DrawingSession {
  /** The drawing open on a document. */
  open: (key: string) => OpenDrawing | null;
  /** The marks now on the document are that drawing: just opened, just saved, or just written by an edit. */
  follow: (key: string, drawing: OpenDrawing, marks: readonly PlacedShape[]) => void;
  /** The marks now on the document are a copy of a stored drawing that is never written: they count as saved until they change. */
  copy: (key: string, id: string, marks: readonly PlacedShape[]) => void;
  /** No drawing is open on the document any more, and the marks on it are in none. */
  end: (key: string) => void;
  /** Forgets every document that is not in the list, its marks set aside too (a closed PDF: it comes back empty). */
  keepOnly: (keys: readonly string[]) => void;
  /** Open drawings take the present names of the stored ones. */
  rename: (drawings: readonly { id: string; name: string }[]) => void;
  /** The open drawing, when the marks on that document are an edit of it that is not written yet. */
  toWrite: (key: string, marks: readonly PlacedShape[]) => OpenDrawing | null;
  /** Before `next` replaces the marks on a document: sets them aside unless they are saved. True when it did. */
  setAside: (key: string, marks: readonly PlacedShape[], next: readonly PlacedShape[], isSaved: (id: string) => boolean) => boolean;
  /** The document's own marks are not (all) on it: a drawing or a copy of one is, or some were set aside. */
  isCovered: (key: string) => boolean;
  /** Marks of the document are in no drawing: on it, or set aside. */
  hasUnsaved: (key: string, marks: readonly PlacedShape[], isSaved: (id: string) => boolean) => boolean;
  /** The marks set aside on a document, with those on the page when they too are in no drawing. Ends the open drawing. */
  takeBack: (key: string, marks: readonly PlacedShape[], isSaved: (id: string) => boolean) => PlacedShape[];
}

export function createDrawingSession(): DrawingSession {
  const open = new Map<string, OpenDrawing>();
  /** per document: the marks last opened, saved or written there, and the drawing that has them */
  const saved = new Map<string, { id: string; text: string }>();
  const aside = new Map<string, PlacedShape[]>();

  const end = (key: string) => {
    open.delete(key);
    saved.delete(key);
  };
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
    open: (key) => open.get(key) ?? null,
    follow: (key, drawing, marks) => {
      open.set(key, drawing);
      saved.set(key, { id: drawing.id, text: textOf(marks) });
    },
    copy: (key, id, marks) => {
      open.delete(key);
      saved.set(key, { id, text: textOf(marks) });
    },
    end,
    keepOnly: (keys) => {
      for (const lots of [open, saved, aside]) for (const key of lots.keys()) if (!keys.includes(key)) lots.delete(key);
    },
    rename: (drawings) => {
      for (const [key, drawing] of open) {
        const name = drawings.find((d) => d.id === drawing.id)?.name;
        if (name !== undefined) open.set(key, { ...drawing, name });
      }
    },
    toWrite: (key, marks) => {
      const drawing = open.get(key);
      return drawing && saved.get(key)?.text !== textOf(marks) ? drawing : null;
    },
    setAside: (key, marks, next, isSaved) => {
      if (!unsaved(key, marks, isSaved) || textOf(marks) === textOf(next)) return false;
      aside.set(key, together(marks, aside.get(key) ?? []));
      return true;
    },
    isCovered: (key) => saved.has(key) || aside.has(key),
    // (what an open drawing could not take yet is told on the drawing itself)
    hasUnsaved: (key, marks, isSaved) => aside.has(key) || (!open.has(key) && unsaved(key, marks, isSaved)),
    takeBack: (key, marks, isSaved) => {
      const back = together(unsaved(key, marks, isSaved) ? marks : [], aside.get(key) ?? []);
      aside.delete(key);
      end(key);
      return back;
    },
  };
}
