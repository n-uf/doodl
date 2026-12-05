/**
 * Importing notes: merge a notes file (or pasted notes JSON) into the notes of the page, and the small panel
 * that asks for one. The merge is pure (no DOM), so it runs in Node; the file goes through `parseNotes`, so
 * a format error comes back as its own clear message and changes nothing.
 *
 * Merging is by note id:
 * - an id the page does not have yet is added (after the notes already there);
 * - the same id with the same comment and time is the same note: left as it is;
 * - the same id with another comment or time is a conflict: the note already on the page is kept, and the
 *   message counts them. (Nothing in the overlay edits a note, so a different one with a known id is another
 *   note that got the same id, or a note changed in the file by hand.)
 * - notes of a `kind` or `mode` this version cannot show (`unsupported`) are kept the same way, by id, and
 *   the ids of both lists are checked together, so an id is never on the page twice;
 * - the ids are looked up in a Map, so the merge is linear in the size of the file;
 * - text over 2 MB, or a merge that would leave more than 1,000 notes, is refused with a message;
 * - a file made on another page (another path) is still merged, and the message says where it is from.
 */

import { guardKeys } from "./comment";
import { el } from "./dom";
import { gripFor, movable } from "./drag";
import { parseNotes } from "./notes";
import type { NotesDocument } from "./notes";
import { withoutStatus } from "./storage";
import { ESCAPE_KEY, action } from "./ui";

export interface MergeResult {
  /** The notes after the merge (the same document, when the text was not a notes file). */
  document: NotesDocument;
  /** False when the text could not be read as notes. `message` says why. */
  ok: boolean;
  /** How many notes were added (including ones this version cannot show). */
  added: number;
  message: string;
}

/** An import reads at most this much text (2 MB), and leaves a page with at most this many notes. */
export const MAX_IMPORT_CHARS = 2_000_000;
export const MAX_NOTES = 1000;

const count = (n: number): string => `${n} note${n === 1 ? "" : "s"}`;
const pathOf = (url: string): string => {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
};

export function mergeNotes(current: NotesDocument, text: string): MergeResult {
  const refuse = (reason: string): MergeResult => ({ document: current, ok: false, added: 0, message: `Could not import: ${reason}` });
  if (text.length > MAX_IMPORT_CHARS) return refuse("the text is over 2 MB.");
  let file: NotesDocument;
  try {
    file = parseNotes(text);
  } catch (error) {
    return refuse((error as Error).message);
  }
  const notes = [...current.notes];
  const unsupported = [...(current.unsupported ?? [])];
  // Every id on the page, known notes and notes of a newer kind alike (both lists), so one id never appears twice.
  type Item = Record<string, unknown>;
  const ids = new Map<unknown, Item>([...notes, ...unsupported].map((item) => [item.id, item as unknown as Item]));
  let kept = 0;
  let added = 0;
  let hidden = 0;
  const take = (item: Item, list: Item[], isHidden: boolean): void => {
    const mine = ids.get(item.id);
    if (mine) kept += +(mine.comment !== item.comment || mine.createdAt !== item.createdAt);
    else {
      ids.set(item.id, item);
      list.push(item);
      if (isHidden) hidden++;
      else added++;
    }
  };
  for (const note of withoutStatus(file.notes)) take(note as unknown as Item, notes as unknown as Item[], false);
  for (const raw of file.unsupported ?? []) take(raw, unsupported, true);
  const total = added + hidden;
  if (total && notes.length + unsupported.length > MAX_NOTES) {
    return refuse(`the page would have ${notes.length + unsupported.length} notes (the limit is ${MAX_NOTES}).`);
  }
  let message = total ? `Imported ${count(total)}.` : "Nothing new to import.";
  if (kept) message += ` Kept your ${count(kept)}: the file has others with the same id.`;
  if (hidden) message += ` ${count(hidden)} made by a newer doodl can't be shown.`;
  const from = pathOf(file.page.url);
  if (from !== pathOf(current.page.url)) message += ` The file is from another page (${from.slice(0, 60)}).`;
  return { document: { ...current, notes, ...(unsupported.length ? { unsupported } : {}) }, ok: true, added: total, message };
}

export interface ImportPanelOptions {
  doc: Document;
  /** Where the panel goes: the overlay's stack of panels above the dock. */
  root: ParentNode;
  /** Gets the text of the file or the paste. Returns whether it worked, and what to tell the person. */
  onText(text: string): { ok: boolean; message: string };
  /** Closes the panel (after a successful import, or "Close"). */
  onClose(): void;
}

/**
 * The panel: a header, a file picker, a field for pasted JSON, and a line for the result. It is moved by its header
 * or its frame (not stored). Returns a way to remove it, and to put it back on screen.
 */
export function openImportPanel({ doc, root, onText, onClose }: ImportPanelOptions): { destroy(): void; clamp(): void } {
  const grip = gripFor(doc, "Move the import panel");
  const head = el<HTMLDivElement>(doc, "div", { className: "head" }, grip, doc.createTextNode("Import notes"));
  const file = el<HTMLInputElement>(doc, "input", { type: "file", accept: ".json,application/json" });
  const field = el<HTMLTextAreaElement>(doc, "textarea", { rows: 5, placeholder: "Or paste notes JSON here", dir: "auto" });
  const message = el<HTMLDivElement>(doc, "div", { className: "status" });
  // What is typed here is not the page's: it stays inside the overlay (Escape goes on to the overlay's own listener).
  guardKeys(field);
  const form = el<HTMLFormElement>(
    doc,
    "form",
    { className: "import" },
    head,
    file,
    field,
    message,
    el(
      doc,
      "div",
      { className: "actions" },
      action(doc, "Close", { kind: "quiet", hint: "Esc", keys: ESCAPE_KEY, onclick: () => onClose() }),
      action(doc, "Import", { kind: "primary", type: "submit" }),
    ),
  );
  form.setAttribute("aria-label", "Import notes");
  message.setAttribute("role", "alert");

  const run = (text: string): void => {
    const result = onText(text);
    if (result.ok) onClose();
    else message.textContent = result.message;
  };
  // A file read finishing after the panel was closed (or the overlay removed) is ignored.
  let open = true;
  file.onchange = () => {
    // At most 6 MB are read: a valid file (up to 2 million characters, 3 bytes each at the most) fits, and anything
    // bigger is cut there and refused by `mergeNotes` ("over 2 MB"), without reading a file of gigabytes into memory.
    file.files?.[0]?.slice(0, 6e6).text().then((text) => open && run(text), () => open && (message.textContent = "Could not read it."));
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    if (field.value.trim()) run(field.value);
    else message.textContent = "Choose a file or paste JSON first.";
  };
  root.append(form);
  const move = movable(form, { grip, handles: [head] });
  field.focus({ preventScroll: true });
  return {
    destroy() {
      open = false;
      move.destroy();
      form.remove();
    },
    clamp: move.clamp,
  };
}
