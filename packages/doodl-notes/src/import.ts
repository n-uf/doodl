/**
 * Importing notes: merge a notes file (or pasted notes JSON) into the notes of the page, and the small panel
 * that asks for one. The merge is pure (no DOM), so it runs in Node; the file goes through `parseNotes`, so
 * a format error comes back as its own clear message and changes nothing.
 *
 * Merging is by note id:
 * - an id the page does not have yet is added (after the notes already there);
 * - the same id with the same comment and time is the same note: left as it is;
 * - the same id with another comment or time is a conflict: the note already on the page is kept, and the
 *   message names it. (Nothing in the overlay edits a note, so a different one with a known id is another
 *   note that got the same id, or a note changed in the file by hand.)
 * - notes of a `kind` or `mode` this version cannot show (`unsupported`) are kept the same way, by id.
 */

import { el } from "./dom";
import { parseNotes } from "./notes";
import type { NotesDocument } from "./notes";
import { withoutStatus } from "./storage";

export interface MergeResult {
  /** The notes after the merge (the same document, when the text was not a notes file). */
  document: NotesDocument;
  /** False when the text could not be read as notes. `message` says why. */
  ok: boolean;
  /** How many notes were added (including ones this version cannot show). */
  added: number;
  message: string;
}

const count = (n: number): string => `${n} note${n === 1 ? "" : "s"}`;

export function mergeNotes(current: NotesDocument, text: string): MergeResult {
  let file: NotesDocument;
  try {
    file = parseNotes(text);
  } catch (error) {
    return { document: current, ok: false, added: 0, message: `Could not import: ${(error as Error).message}` };
  }
  const notes = [...current.notes];
  const unsupported = [...(current.unsupported ?? [])];
  const kept: number[] = [];
  let added = 0;
  let hidden = 0;
  for (const note of withoutStatus(file.notes)) {
    const at = notes.findIndex((mine) => mine.id === note.id);
    const mine = notes[at];
    if (!mine) {
      notes.push(note);
      added++;
    } else if (mine.comment !== note.comment || mine.createdAt !== note.createdAt) {
      kept.push(at + 1);
    }
  }
  for (const raw of file.unsupported ?? []) {
    if (!unsupported.some((mine) => mine.id === raw.id)) {
      unsupported.push(raw);
      hidden++;
    }
  }
  let message = added + hidden ? `Imported ${count(added + hidden)}.` : "Nothing new to import.";
  if (kept.length) message += ` Kept your note ${kept.join(", ")}: the file has another note with that id.`;
  if (hidden) message += ` ${count(hidden)} made by a newer doodl can't be shown.`;
  return { document: { ...current, notes, ...(unsupported.length ? { unsupported } : {}) }, ok: true, added: added + hidden, message };
}

export interface ImportPanelOptions {
  doc: Document;
  root: ShadowRoot;
  /** Gets the text of the file or the paste. Returns whether it worked, and what to tell the person. */
  onText(text: string): { ok: boolean; message: string };
  /** Closes the panel (after a successful import, or "Close"). */
  onClose(): void;
}

/** The panel: a file picker, a field for pasted JSON, and a line for the result. Returns a way to remove it. */
export function openImportPanel({ doc, root, onText, onClose }: ImportPanelOptions): { destroy(): void } {
  const file = el<HTMLInputElement>(doc, "input", { type: "file", accept: ".json,application/json" });
  const field = el<HTMLTextAreaElement>(doc, "textarea", { rows: 5, placeholder: "Or paste notes JSON here" });
  const message = el<HTMLDivElement>(doc, "div", { className: "status" });
  const form = el<HTMLFormElement>(
    doc,
    "form",
    { className: "import" },
    file,
    field,
    message,
    el(
      doc,
      "div",
      { className: "actions" },
      el<HTMLButtonElement>(doc, "button", { type: "submit", textContent: "Import" }),
      el<HTMLButtonElement>(doc, "button", { type: "button", textContent: "Close", onclick: () => onClose() }),
    ),
  );
  form.setAttribute("aria-label", "Import notes");
  message.setAttribute("role", "alert");

  const run = (text: string): void => {
    const result = onText(text);
    if (result.ok) onClose();
    else message.textContent = result.message;
  };
  file.onchange = () => {
    file.files?.[0]?.text().then(run, () => (message.textContent = "Could not read the file."));
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    if (field.value.trim()) run(field.value);
    else message.textContent = "Choose a file or paste notes JSON first.";
  };
  root.append(form);
  field.focus({ preventScroll: true });
  return { destroy: () => form.remove() };
}
