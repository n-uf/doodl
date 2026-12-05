/**
 * The list of the page's notes, a drop-down from the "Notes" button: each note with its number, its colour, the start
 * of its comment and what is wrong with it (not found on the page, the page changed there). Picking one scrolls to it
 * and opens it. Notes of a newer kind, which this version cannot show, are listed last and cannot be picked. Lost
 * notes are in this list too: it is the one place the notes that are not on the page are told.
 *
 * The panel has a header ("Notes on this page" and the count) that stays at the top while the rows scroll; it is
 * moved by the header (not by its rows or its scrollbar), and not remembered.
 */

import { el } from "./dom";
import { gripFor, movable } from "./drag";
import type { Note } from "./notes";
import { colorOf } from "./palette";

export interface NoteListOptions {
  doc: Document;
  /** Where the panel goes: the overlay's stack of panels above the dock. */
  root: ParentNode;
  /** Every note shown, in badge order. */
  notes: readonly Note[];
  /** What is wrong with a note ("not found", "page changed here", "shared, read-only"), or nothing. */
  stateOf(note: Note): string | undefined;
  /** What to say of the notes of a newer kind (their comments, as written). */
  unsupported: readonly string[];
  onPick(id: string): void;
}

export function openNoteList({ doc, root, notes, stateOf, unsupported, onPick }: NoteListOptions): { destroy(): void; clamp(): void } {
  const rows = notes.map((note, index) => {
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
  const grip = gripFor(doc, "Move the list of notes");
  const head = el<HTMLDivElement>(doc, "div", { className: "head" }, grip, doc.createTextNode("Notes on this page"), el(doc, "span", { className: "muted", textContent: String(notes.length + unsupported.length) }));
  const list = el<HTMLDivElement>(
    doc,
    "div",
    { className: "list" },
    head,
    ...rows,
    // The comment is cut short by the style sheet, whatever its length; a note of a newer kind may hold anything, and only a string is shown.
    ...unsupported.map((textContent) => el(doc, "p", { className: "muted", textContent })),
  );
  list.setAttribute("role", "dialog");
  list.setAttribute("aria-label", "Notes");
  root.append(list);
  // (The list scrolls, and its scrollbar is its own edge: only the header moves it.)
  const move = movable(list, { grip, handles: [head], frame: false });
  (rows[0] ?? list).focus({ preventScroll: true });
  return {
    destroy() {
      move.destroy();
      list.remove();
    },
    clamp: move.clamp,
  };
}
