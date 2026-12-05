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
 * The panel has a header (a grip, "Notes on this page", the count and ×) that stays at the top while the rows scroll;
 * it is moved by the header (not by its rows or its scrollbar), and not remembered.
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
  /** What to say of the notes of a newer kind (their comments, as written). */
  unsupported: readonly string[];
}

export interface NoteListOptions extends NoteListData {
  doc: Document;
  /** Where the panel goes: the overlay's stack of panels above the dock. */
  root: ParentNode;
  onPick(id: string): void;
  /** The × button was pressed. */
  onClose(): void;
  /** The person is moving the panel (at every step of a drag, and when it ends): what keeps clear of it is placed again. */
  onMoved?(): void;
}

export interface NoteList {
  destroy(): void;
  /** Put the panel back on screen. */
  clamp(): void;
  /** Show these notes now (the rows are made again; the focus stays on the row at the same place). */
  update(data: NoteListData): void;
  /** Is this node (an element of the shadow root, such as the focused one) in the panel? */
  contains(node: Node | null | undefined): boolean;
  /** Where the panel is (viewport px). */
  rect(): DOMRect;
}

export function openNoteList({ doc, root, onPick, onClose, onMoved, ...first }: NoteListOptions): NoteList {
  let rows: HTMLButtonElement[] = [];
  const count = el<HTMLSpanElement>(doc, "span", { className: "muted" });
  const grip = gripFor(doc, "Move the list of notes");
  const close = el<HTMLButtonElement>(doc, "button", { type: "button", className: "quiet close-list", title: "Close notes list", onclick: onClose }, icon(doc, "close", 16));
  close.setAttribute("aria-label", "Close notes list");
  const head = el<HTMLDivElement>(doc, "div", { className: "head" }, grip, doc.createTextNode("Notes on this page"), count, close);
  const list = el<HTMLDivElement>(doc, "div", { className: "list" }, head);
  list.setAttribute("role", "dialog");
  list.setAttribute("aria-label", "Notes");

  const render = ({ notes, stateOf, unsupported }: NoteListData): void => {
    rows = notes.map((note, index) => {
      const dot = el<HTMLElement>(doc, "i", { className: "dot" });
      dot.style.setProperty("--c", colorOf(note));
      const state = stateOf(note);
      return el<HTMLButtonElement>(
        doc,
        "button",
        { type: "button", className: "quiet", onclick: () => onPick(note.id) },
        dot,
        el(doc, "b", { textContent: String(index + 1) }),
        el(doc, "span", { className: "snip", textContent: note.comment || "(no comment)" }),
        ...(state ? [el(doc, "span", { className: "muted", textContent: state })] : []),
      );
    });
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
  (rows[0] ?? close).focus({ preventScroll: true });
  return {
    destroy() {
      move.destroy();
      list.remove();
    },
    clamp: move.clamp,
    update(data) {
      // The row that has the focus is found again by its place, so a list that changes under the keyboard keeps it.
      const at = rows.indexOf((list.getRootNode() as ShadowRoot).activeElement as HTMLButtonElement);
      render(data);
      if (at >= 0) (rows[Math.min(at, rows.length - 1)] ?? close).focus({ preventScroll: true });
    },
    contains: (node) => (node ? list.contains(node) : false),
    rect: () => list.getBoundingClientRect(),
  };
}
