/**
 * The one place that knows, for each document, which marks are on it, which saved drawing is open there, and whether the
 * marks are saved. Plain state, no React (use-saved-drawings.ts drives it, and shows only what `state` says).
 *
 * - A document has at most one open drawing, and its marks are saved into that one, also while another document is on
 *   screen.
 * - A drawing that is no longer stored, or no longer holds the marks on a document, is not open there (`check`, `remove`).
 *   Marks of it that are still on the document are the document's own from then on: unsaved. One that only got more
 *   marks in another tab stays open: all that is on the document is in it.
 * - A write that failed counts as long as the marks differ from what is stored.
 * - Marks that are in no saved drawing are never thrown away when a drawing opens on their document: they are set aside,
 *   one lot per document, and come back when the visitor chooses the document itself, which closes the drawing.
 */

import { documentKey, type Drawing, type DrawingDocument, type PlacedShape, type WriteProblem } from "@/lib/drawings";

export interface OpenDrawing {
  id: string;
  name: string;
  /** its `updatedAt` as last read or written here */
  seen: number;
}

interface Sheet {
  document: DrawingDocument;
  marks: readonly PlacedShape[];
  /** the text of `marks`, once it was asked for */
  text: string | null;
  open: OpenDrawing | null;
  /**
   * The marks last opened, saved or written here, and the drawing that has them (`seen`: its `updatedAt` then). No id: the
   * visitor deleted it, and them.
   */
  safe: { id: string | null; seen: number; text: string } | null;
  /** why the last write into the open drawing failed */
  problem: WriteProblem | null;
  aside: PlacedShape[];
}

/** What there is to say of a document's marks. */
export interface SheetState {
  document: DrawingDocument;
  marks: readonly PlacedShape[];
  /** the drawing its edits go into */
  open: OpenDrawing | null;
  /** the marks differ from what was last opened, saved or written */
  edited: boolean;
  /** why the open drawing could not take the last edit, which is still on the document */
  problem: WriteProblem | null;
  /** some of its marks, on it or set aside, are in no drawing and will not get into one by themselves */
  unsaved: boolean;
  /** what Save has to do: make a new drawing of the marks on it, or try the open one again; `null`: nothing */
  toSave: "new" | "again" | null;
  /** its own marks are not (all) on it: a drawing or a copy of one is, or some were set aside */
  covered: boolean;
}

/** Where a drawing was when it was deleted, for `bringBack`. */
export type ClosedOn = { key: string; open: OpenDrawing | null; seen: number; text: string }[];

/** Equal for the same marks on the same pages. */
const textOf = (marks: readonly PlacedShape[]) => JSON.stringify(marks.map(({ page, shape }) => [page ?? 0, shape]));

/** Equal for the same mark on the same page, whatever the order of its fields: another tab wrote it. */
const markText = ({ page, shape }: PlacedShape) =>
  JSON.stringify([page ?? 0, shape], (_, value: unknown) =>
    typeof value === "object" && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value,
  );

/** Every one of the marks is in the drawing, as it is. */
function holds(drawing: Pick<Drawing, "shapes">, marks: readonly PlacedShape[]): boolean {
  const has = new Set(drawing.shapes.map(markText));
  return marks.every((mark) => has.has(markText(mark)));
}

/** A mark that is in both lots is kept as the first has it. */
function together(first: readonly PlacedShape[], second: readonly PlacedShape[]): PlacedShape[] {
  const has = new Set(first.map((mark) => mark.shape.id));
  return [...first, ...second.filter((mark) => !has.has(mark.shape.id))];
}

/** `key` is always the `documentKey` of the document meant. */
export function createDrawingSession() {
  const sheets = new Map<string, Sheet>();

  const at = (key: string): Sheet => {
    const sheet = sheets.get(key);
    if (!sheet) throw new Error(`no document ${key}`);
    return sheet;
  };
  const text = (sheet: Sheet) => (sheet.text ??= textOf(sheet.marks));
  const edited = (sheet: Sheet) => sheet.safe?.text !== text(sheet);
  /** The marks on it are in no drawing. */
  const loose = (sheet: Sheet) => sheet.marks.length > 0 && edited(sheet);
  const close = (sheet: Sheet, safe: Sheet["safe"] = null) => void Object.assign(sheet, { open: null, problem: null, safe });

  return {
    keys: () => [...sheets.keys()],

    state(key: string): SheetState {
      const sheet = at(key);
      const { document, marks, open, safe, aside } = sheet;
      const problem = sheet.problem && edited(sheet) ? sheet.problem : null;
      return {
        document,
        marks,
        open,
        edited: edited(sheet),
        problem,
        // (what an open drawing could not take is told on the drawing itself)
        unsaved: aside.length > 0 || (!open && loose(sheet)),
        toSave: open ? (problem ? "again" : null) : marks.length > 0 ? "new" : null,
        covered: safe !== null || aside.length > 0,
      };
    },

    /** These marks are on the document now. */
    note(document: DrawingDocument, marks: readonly PlacedShape[]): void {
      const sheet = sheets.get(documentKey(document));
      if (!sheet) sheets.set(documentKey(document), { document, marks, text: null, open: null, safe: null, problem: null, aside: [] });
      else if (sheet.marks !== marks) Object.assign(sheet, { document, marks, text: null });
    },

    /** Forgets every document that is not in the list, its marks set aside too (a closed PDF: it comes back empty). */
    keepOnly(keys: readonly string[]): void {
      for (const key of sheets.keys()) if (!keys.includes(key)) sheets.delete(key);
    },

    /** The marks on the document are that drawing: just opened, just saved, or just written by an edit. */
    follow(key: string, open: OpenDrawing): void {
      const sheet = at(key);
      Object.assign(sheet, { open, problem: null, safe: { id: open.id, seen: open.seen, text: text(sheet) } });
    },

    /** The marks on the document are a copy of a stored drawing that is never written: they are safe until they change. */
    copy(key: string, id: string, seen: number): void {
      close(at(key), { id, seen, text: text(at(key)) });
    },

    /** The open drawing could not take the marks; one that is gone, or has other marks by now, closes. True when it is news. */
    failed(key: string, reason: WriteProblem): boolean {
      const sheet = at(key);
      const news = sheet.problem !== reason;
      if (reason === "full" || reason === "blocked") sheet.problem = reason; // the next edit tries again
      else close(sheet);
      return news;
    },

    /** The marks are as they are stored again, so a problem from before is over. True when there was one. */
    recovered(key: string): boolean {
      const sheet = at(key);
      if (!sheet.problem || edited(sheet)) return false;
      sheet.problem = null;
      return true;
    },

    /**
     * Looks each drawing up where they are stored: one that is gone, or that another tab took marks of this document out of,
     * has these no more and closes. `undefined`: it cannot be looked up now, so nothing is known to have changed.
     */
    check(read: (id: string, seen: number) => Pick<Drawing, "name" | "updatedAt" | "shapes"> | null | undefined): void {
      for (const sheet of sheets.values()) {
        if (!sheet.safe?.id) continue;
        const found = read(sheet.safe.id, sheet.safe.seen);
        if (found === undefined) continue;
        const changed = found?.updatedAt !== sheet.safe.seen;
        if (!found || (changed && !holds(found, sheet.marks))) {
          close(sheet);
          continue;
        }
        if (sheet.open) sheet.open = { ...sheet.open, name: found.name };
        // it has these marks and no others: this is it, as it is stored now
        if (changed && found.shapes.length === sheet.marks.length) {
          sheet.safe = { ...sheet.safe, seen: found.updatedAt, text: text(sheet) };
          if (sheet.open) sheet.open.seen = found.updatedAt;
        }
      }
    },

    /**
     * The visitor deleted a drawing. Where it is open on the document on screen (`shown`), its marks go with it, and need
     * no saving. On any other they stay, unsaved: the visitor did not see them go.
     */
    remove(id: string, shown: string): ClosedOn {
      const closed: ClosedOn = [];
      for (const [key, sheet] of sheets) {
        const { open, safe } = sheet;
        if (safe?.id !== id) continue;
        closed.push({ key, open, seen: safe.seen, text: safe.text });
        close(sheet, open && key === shown ? { ...safe, id: null } : null);
      }
      return closed;
    },

    /** It is stored again, `updatedAt` as it says: it is open again where the marks still are the stored ones, if nothing else is. */
    bringBack(id: string, updatedAt: number, closed: ClosedOn): void {
      for (const { key, open, seen, text: was } of closed) {
        const sheet = sheets.get(key);
        if (seen !== updatedAt) continue; // another tab had put other marks into it
        if (sheet && !sheet.safe?.id && text(sheet) === was) Object.assign(sheet, { open, problem: null, safe: { id, seen, text: was } });
      }
    },

    /** Before `next` replaces the marks on a document: closes the drawing there, and sets aside marks that are in none. True when it did. */
    setAside(key: string, next: readonly PlacedShape[]): boolean {
      const sheet = at(key);
      const needed = loose(sheet) && text(sheet) !== textOf(next);
      if (needed) sheet.aside = together(sheet.marks, sheet.aside);
      close(sheet); // before the marks change: they are not an edit of the drawing that was open
      return needed;
    },

    /** Closes the drawing and returns the document's own marks: those set aside, with those on it that are in no drawing. */
    takeBack(key: string): PlacedShape[] {
      const sheet = at(key);
      const back = together(loose(sheet) ? sheet.marks : [], sheet.aside);
      close(sheet);
      sheet.aside = [];
      return back;
    },
  };
}
