/**
 * An open note: the box that opens when a note's badge is clicked (or picked in the list). It shows the note's
 * number, colour dot and status, and its comment, with Delete, Close and Edit, and the colours. "Edit" turns the
 * comment into the comment field in the same box ("Cancel" on the left, "Save" on the right). A read-only note (from
 * a share link) has only "Close".
 *
 * The box sits beside the note's badge and follows it while the page (or a panel) scrolls, staying inside the window.
 *
 * Esc is the dismiss of whatever the box shows: it leaves the edit, or closes the note (`dismiss`, called by the
 * overlay's own key listener, which sees Escape first).
 */

import { commentForm, guardKeys } from "./comment";
import type { CommentField } from "./comment";
import { el } from "./dom";
import type { Note } from "./notes";
import { colorOf, swatches } from "./palette";
import { action, placeNear } from "./ui";

export interface NoteViewOptions {
  doc: Document;
  root: ShadowRoot;
  note: Note;
  /** The note's number in the list (1-based). */
  number: number;
  /** What to say beside the number: "not found", "page changed here", "shared, read-only", or nothing. */
  status?: string;
  /** Shared notes can be read, not changed. */
  readOnly: boolean;
  /** Where the note's badge is now, in viewport px (asked again as the page scrolls). Undefined, or empty when the badge is hidden: the box goes in the middle. */
  near(): DOMRect | undefined;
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

export function openNoteView(options: NoteViewOptions): NoteView {
  const { doc, root, readOnly } = options;
  const win = doc.defaultView as Window;
  let note = options.note;
  let form: CommentField | undefined;

  const dot = el<HTMLElement>(doc, "i", { className: "dot" });
  const head = el<HTMLDivElement>(doc, "div", { className: "head" }, dot, doc.createTextNode(`Note ${options.number}`));
  if (options.status) head.append(el(doc, "span", { className: "muted", textContent: options.status }));
  const text = el<HTMLParagraphElement>(doc, "p");

  const edit = action(doc, "Edit", { kind: "primary", onclick: () => startEdit() });
  const close = action(doc, "Close", { kind: "quiet", hint: "Esc", onclick: options.onClose });
  const remove = action(doc, "Delete", { kind: "quiet", name: "danger", onclick: options.onDelete });
  const buttons = readOnly ? [close] : [remove, close, edit];
  for (const button of buttons) guardKeys(button);
  const actions = el<HTMLDivElement>(doc, "div", { className: "actions" }, ...buttons);
  // The colours are made once, and keep their own pressed mark.
  const colors = swatches(doc, colorOf(note), options.onColor, note.kind);

  const card = el<HTMLDivElement>(doc, "div", { className: "card" }, head);
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", `Note ${options.number}`);
  card.style.width = `${WIDTH}px`;
  // Beside the badge, inside the window: again whenever the box changes its height, or the page scrolls.
  const place = (): void => placeNear(doc, card, options.near(), WIDTH);

  function show(): void {
    form?.destroy();
    form = undefined;
    text.textContent = note.comment || "(no comment)";
    text.classList.toggle("muted", !note.comment);
    card.replaceChildren(head, text, ...(readOnly ? [] : [colors]), actions);
    place();
  }
  function startEdit(): void {
    const leave = (): void => {
      show();
      edit.focus();
    };
    form = commentForm({
      doc,
      value: note.comment,
      saveLabel: "Save",
      cancelLabel: "Cancel",
      onSave(comment) {
        options.onSave(comment);
        leave();
      },
      onCancel: leave,
    });
    card.replaceChildren(head, form.form);
    place();
    form.focus();
  }
  const paint = (): void => card.style.setProperty("--c", colorOf(note));
  paint();
  root.append(card);
  show();
  (readOnly ? close : edit).focus({ preventScroll: true });
  let frame = 0;
  const onScroll = (): void => {
    if (!frame) frame = win.requestAnimationFrame(() => ((frame = 0), place()));
  };
  // Capturing: a panel's scroll does not bubble, but the window sees it.
  win.addEventListener("scroll", onScroll, { capture: true, passive: true });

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
    destroy() {
      if (frame) win.cancelAnimationFrame(frame);
      win.removeEventListener("scroll", onScroll, true);
      card.remove();
    },
  };
}
