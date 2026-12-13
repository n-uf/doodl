/**
 * The list of the page's notes, opened by the "Notes" button above the dock: each note with its number, its colour,
 * the start of its comment and what is wrong with it (not found on the page, the page changed there). Picking one
 * scrolls to it and opens it. Notes of a newer kind, which this version cannot show, are listed last and cannot be
 * picked. Lost notes are in this list too: it is the one place the notes that are not on the page are told.
 *
 * The list stays open until it is closed on purpose: by its × button, by the Notes button pressed again, or by Esc
 * while the focus is in it (the overlay reads that key). Picking a note, a page click, an open note, adding notes and
 * scrolling leave it alone, and it is brought up to date (`update`) whenever the notes or their statuses change.
 *
 * The panel has a header (a grip, "Notes on this page", the count, "Delete all" and ×) that stays at the top while the
 * rows scroll; it is moved by the header (not by its rows or its scrollbar), and not remembered.
 *
 * A row is the note's button (`.pick`) and, for a note that is the person's own, a trash button (`.trash`, "Delete note
 * N"): it shows on hover and focus (always, where there is no hover) and is always reachable by Tab. A shared note (read-only)
 * has none, and "Delete all" is greyed with no note of the person's own. The list updates as notes go, and the focus
 * goes to the row that took the place of the one deleted (or the one before it, for the last), or to × when none is left.
 */

import { el } from "./dom";
import { gripFor, movable } from "./drag";
import { icon } from "./icons";
import type { Note } from "./notes";
import { colorOf } from "./palette";

/** What the list shows (given again to `update` when it changes). */
export interface NoteListData {
  /** Every note shown, in badge order. */
  notes: readonly Note[];
  /** What is wrong with a note ("not found", "page changed here", "shared, read-only"), or nothing. */
  stateOf(note: Note): string | undefined;
  /** Is this note the person's own (it can be deleted here)? A shared one is read-only. */
  deletable(note: Note): boolean;
  /** What to say of the notes of a newer kind (their comments, as written). */
  unsupported: readonly string[];
}

export interface NoteListOptions extends NoteListData {
  doc: Document;
  /** Where the panel goes: the overlay's stack of panels above the dock. */
  root: ParentNode;
  onPick(id: string): void;
  /** The trash button of a row: delete this note (the overlay records it and offers Undo; the list is given the notes again). */
  onDelete(id: string): void;
  /** "Delete all". */
  onDeleteAll(): void;
  /** The × button was pressed. */
  onClose(): void;
  /** The person is moving the panel (at every step of a drag, and when it ends): what keeps clear of it is placed again. */
  onMoved?(): void;
}

export interface NoteList {
  destroy(): void;
  /** Put the panel back on screen. */
  clamp(): void;
  /** Show these notes now (the rows are made again; the focus stays on the row at the same place, or on the next one if its note went). */
  update(data: NoteListData): void;
  /** Is this node (an element of the shadow root, such as the focused one) in the panel? */
  contains(node: Node | null | undefined): boolean;
  /** Where the panel is (viewport px). */
  rect(): DOMRect;
}

export function openNoteList({ doc, root, onPick, onDelete, onDeleteAll, onClose, onMoved, ...first }: NoteListOptions): NoteList {
  /** One element for each note: the row, with its note's button first and its trash button, if it has one, second. */
  let rows: HTMLDivElement[] = [];
  const count = el<HTMLSpanElement>(doc, "span", { className: "muted" });
  const grip = gripFor(doc, "Move the list of notes");
  const deleteAll = el<HTMLButtonElement>(doc, "button", { type: "button", className: "quiet danger delete-all", textContent: "Delete all", onclick: onDeleteAll });
  deleteAll.setAttribute("aria-label", "Delete all notes");
  const close = el<HTMLButtonElement>(doc, "button", { type: "button", className: "quiet close-list", title: "Close notes list", onclick: onClose }, icon(doc, "close", 16));
  close.setAttribute("aria-label", "Close notes list");
  const head = el<HTMLDivElement>(doc, "div", { className: "head" }, grip, doc.createTextNode("Notes on this page"), count, deleteAll, close);
  const list = el<HTMLDivElement>(doc, "div", { className: "list" }, head);
  list.setAttribute("role", "dialog");
  list.setAttribute("aria-label", "Notes");

  /** What the rows are made of but their words and dots: when only those change, the rows are kept (a click under the pointer is not lost). */
  let shape = "";
  let words: Array<{ dot: HTMLElement; snip: HTMLElement }> = [];
  /** The id of the note of each row. */
  let ids: string[] = [];
  const shapeOf = ({ notes, stateOf, deletable, unsupported }: NoteListData): string =>
    JSON.stringify([notes.map((note) => [note.id, stateOf(note) ?? null, deletable(note)]), unsupported]);
  const snippet = (note: Note): string => (note.comment.trim() === "" ? "(no comment)" : note.comment);
  /** The rows stay, with the notes' new words and colours. */
  const retouch = (notes: readonly Note[]): void => {
    notes.forEach((note, index) => {
      const mine = words[index]!;
      mine.dot.style.setProperty("--c", colorOf(note));
      if (mine.snip.textContent !== snippet(note)) mine.snip.textContent = snippet(note);
    });
  };

  const render = (data: NoteListData): void => {
    const { notes, stateOf, deletable, unsupported } = data;
    shape = shapeOf(data);
    words = [];
    ids = notes.map((note) => note.id);
    rows = notes.map((note, index) => {
      const dot = el<HTMLElement>(doc, "i", { className: "dot" });
      dot.style.setProperty("--c", colorOf(note));
      const snip = el(doc, "span", { className: "snip", textContent: snippet(note) });
      words.push({ dot, snip });
      const state = stateOf(note);
      const pick = el<HTMLButtonElement>(
        doc,
        "button",
        { type: "button", className: "quiet pick", onclick: () => onPick(note.id) },
        dot,
        el(doc, "b", { textContent: String(index + 1) }),
        snip,
        ...(state ? [el(doc, "span", { className: "muted", textContent: state })] : []),
      );
      const trash = deletable(note)
        ? el<HTMLButtonElement>(doc, "button", { type: "button", className: "quiet trash", title: "Delete", onclick: () => onDelete(note.id) }, icon(doc, "trash", 16))
        : undefined;
      trash?.setAttribute("aria-label", `Delete note ${index + 1}`);
      return el<HTMLDivElement>(doc, "div", { className: "row" }, pick, ...(trash ? [trash] : []));
    });
    deleteAll.disabled = !notes.some(deletable);
    count.textContent = String(notes.length + unsupported.length);
    list.replaceChildren(
      head,
      ...rows,
      // The comment is cut short by the style sheet, whatever its length; a note of a newer kind may hold anything, and only a string is shown.
      ...unsupported.map((textContent) => el(doc, "p", { className: "muted", textContent })),
    );
  };
  render(first);
  root.append(list);
  // (The list scrolls, and its scrollbar is its own edge: only the header moves it.)
  const move = movable(list, { grip, handles: [head], frame: false, moved: () => onMoved?.() });
  (rows[0]?.firstElementChild as HTMLElement | undefined ?? close).focus({ preventScroll: true });
  return {
    destroy() {
      move.destroy();
      list.remove();
    },
    clamp: move.clamp,
    update(data) {
      // Only words and colours changed (a comment typed): the rows stay, with the focus and the pointer on them.
      if (shapeOf(data) === shape) return retouch(data.notes);
      // The row that has the focus is found again by its note, so a list that changes under the keyboard keeps it (another
      // tab deleting a note above does not move it to the next note): a row whose note was deleted is replaced by the next
      // one (the one before, when it was the last), and from a trash button the focus goes to the trash button of that row
      // (so Enter again deletes the next note).
      const active = (list.getRootNode() as ShadowRoot).activeElement;
      const at = rows.findIndex((row) => row.contains(active));
      const onTrash = at >= 0 && active === rows[at]!.querySelector(".trash");
      const id = ids[at];
      render(data);
      if (at >= 0) {
        const same = ids.indexOf(id!);
        const row = rows[same >= 0 ? same : Math.min(at, rows.length - 1)];
        ((onTrash ? row?.querySelector<HTMLElement>(".trash") : undefined) ?? (row?.firstElementChild as HTMLElement | null | undefined) ?? close).focus({ preventScroll: true });
      } else if (active === deleteAll && deleteAll.disabled) {
        // "Delete all" was pressed: with nothing of the person's own left it greys, and the focus goes to what is left.
        ((rows[0]?.firstElementChild as HTMLElement | undefined) ?? close).focus({ preventScroll: true });
      }
    },
    contains: (node) => (node ? list.contains(node) : false),
    rect: () => list.getBoundingClientRect(),
  };
}
