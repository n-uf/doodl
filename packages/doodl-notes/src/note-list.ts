/**
 * The list of the page's notes, a drop-down from the "Notes" button: each note with its number, its colour, the start
 * of its comment and what is wrong with it (not found on the page, the page changed there). Picking one scrolls to it
 * and opens it. Notes of a newer kind, which this version cannot show, are listed last and cannot be picked. Lost
 * notes are in this list too: it is the one place the notes that are not on the page are told.
 */

import { el } from "./dom";

export interface ListItem {
  id: string;
  /** 1-based, as on the badge. */
  number: number;
  comment: string;
  color?: string;
  /** "not found", "page changed here", "shared", or nothing. */
  state?: string;
}

export interface NoteListOptions {
  doc: Document;
  root: ShadowRoot;
  items: readonly ListItem[];
  /** What to say of the notes of a newer kind (their comments, as written). */
  unsupported: readonly string[];
  onPick(id: string): void;
}

export function openNoteList({ doc, root, items, unsupported, onPick }: NoteListOptions): { destroy(): void } {
  const rows = items.map((item) => {
    const dot = el<HTMLElement>(doc, "i", { className: "dot" });
    if (item.color) dot.style.setProperty("--c", item.color);
    const row = el<HTMLButtonElement>(
      doc,
      "button",
      { type: "button", onclick: () => onPick(item.id) },
      dot,
      el(doc, "b", { textContent: String(item.number) }),
      el(doc, "span", { className: "snip", textContent: item.comment || "(no comment)" }),
      ...(item.state ? [el(doc, "span", { className: "state", textContent: item.state })] : []),
    );
    return row;
  });
  const list = el<HTMLDivElement>(
    doc,
    "div",
    { className: "list" },
    ...rows,
    // The comment is cut short by the style sheet, whatever its length; a note of a newer kind may hold anything, and only a string is shown.
    ...unsupported.map((textContent) => el(doc, "p", { textContent })),
  );
  list.setAttribute("role", "dialog");
  list.setAttribute("aria-label", "Notes");
  root.append(list);
  (rows[0] ?? list).focus({ preventScroll: true });
  return { destroy: () => list.remove() };
}
