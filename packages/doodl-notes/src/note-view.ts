/**
 * An open note: the box that opens when a note's badge is clicked (or picked in the list). It shows the note's
 * number, colour dot and status, and its comment, with Delete, Close and Edit, and the colours. "Edit" turns the
 * comment into the comment field in the same box ("Cancel" on the left, "Save" on the right). A read-only note (from
 * a share link) has only "Close".
 *
 * Esc is the dismiss of whatever the box shows: it leaves the edit, or closes the note (`dismiss`, called by the
 * overlay's own key listener, which sees Escape first).
 */

import { commentForm, guardKeys } from "./comment";
import type { CommentField } from "./comment";
import { el } from "./dom";
import type { Note } from "./notes";
import { swatches, DEFAULT_COLOR } from "./palette";
import { action } from "./ui";

export interface NoteViewOptions {
  doc: Document;
  root: ShadowRoot;
  note: Note;
  /** The note's number in the list (1-based). */
  number: number;
  /** What to say beside the number: "not found on the page", "page changed here", "shared, read-only", or nothing. */
  status?: string;
  /** Shared notes can be read, not changed. */
  readOnly: boolean;
  /** Where the box opens beside: the note's badge, in viewport px. */
  near?: DOMRect;
  onSave(comment: string): void;
  onColor(color: string): void;
  onDelete(): void;
  onClose(): void;
}

export interface NoteView {
  /** True while the comment is being edited. */
  readonly editing: boolean;
  /** The note changed (a new comment or colour): show it. */
  update(note: Note): void;
  /** Save the edit (the key for it); nothing when the box is not editing. */
  submit(): void;
  /** Esc: leave the edit, or close the note. */
  dismiss(): void;
  destroy(): void;
}

const WIDTH = 288;
const GAP = 8;

export function openNoteView(options: NoteViewOptions): NoteView {
  const { doc, root, readOnly } = options;
  const win = doc.defaultView as Window;
  let note = options.note;
  let form: CommentField | undefined;

  const dot = el<HTMLElement>(doc, "i", { className: "dot" });
  const head = el<HTMLDivElement>(doc, "div", { className: "head" }, dot, doc.createTextNode(`Note ${options.number}`));
  if (options.status) head.append(el(doc, "span", { textContent: options.status }));
  const text = el<HTMLParagraphElement>(doc, "p");
  const body = el<HTMLDivElement>(doc, "div");
  body.style.cssText = "display:flex;flex-direction:column;gap:8px";

  const edit = action(doc, "Edit", { kind: "primary", onclick: () => startEdit() });
  const close = action(doc, "Close", { kind: "quiet", hint: "Esc", onclick: options.onClose });
  const remove = action(doc, "Delete", { kind: "quiet", onclick: options.onDelete });
  remove.classList.add("danger");
  const buttons = readOnly ? [close] : [remove, close, edit];
  for (const button of buttons) guardKeys(button);
  const actions = el<HTMLDivElement>(doc, "div", { className: "actions" }, ...buttons);

  const card = el<HTMLDivElement>(doc, "div", { className: "card" }, head, body);
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", `Note ${options.number}`);

  function show(): void {
    form?.destroy();
    form = undefined;
    text.textContent = note.comment || "(no comment)";
    text.style.opacity = note.comment ? "" : ".6";
    // The colours are made once, for the colour the note has now, and keep their own pressed mark.
    body.replaceChildren(text, ...(readOnly ? [] : [colors]), actions);
  }
  const colors = swatches(doc, note.color ?? DEFAULT_COLOR, (color) => {
    options.onColor(color);
  });
  function startEdit(): void {
    form = commentForm({
      doc,
      value: note.comment,
      saveLabel: "Save",
      cancelLabel: "Cancel",
      onSave(comment) {
        options.onSave(comment);
        show();
        edit.focus();
      },
      onCancel() {
        show();
        edit.focus();
      },
    });
    body.replaceChildren(form.form);
    form.focus();
  }
  function paint(): void {
    if (note.color) card.style.setProperty("--c", note.color);
    else card.style.removeProperty("--c");
  }
  paint();
  show();

  // ── Where it goes: beside the badge, kept inside the window ──
  const vw = doc.documentElement.clientWidth || win.innerWidth;
  const vh = doc.documentElement.clientHeight || win.innerHeight;
  const near = options.near;
  card.style.left = `${Math.max(GAP, Math.min(vw - WIDTH - GAP, (near?.left ?? vw / 2) - 9))}px`;
  card.style.top = `${near ? near.bottom + GAP : GAP}px`;
  root.append(card);
  // Now its height is known: above the badge when there is no room below.
  const height = card.offsetHeight;
  if (near && near.bottom + GAP + height > vh) card.style.top = `${Math.max(GAP, near.top - GAP - height)}px`;
  (readOnly ? close : edit).focus({ preventScroll: true });

  return {
    get editing() {
      return form !== undefined;
    },
    update(next) {
      note = next;
      paint();
      if (!form) show();
    },
    submit: () => form?.submit(),
    dismiss() {
      if (!form) return options.onClose();
      show();
      edit.focus();
    },
    destroy: () => card.remove(),
  };
}
