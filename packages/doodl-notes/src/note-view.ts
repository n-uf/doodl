/**
 * An open note: the box that opens when a note's badge is clicked (or picked in the list). It shows the note's
 * number, colour dot and status, its comment, the colours, and Delete and Done. The comment is edited in place:
 * clicking it (or Enter on it, with the keyboard) turns it into a field in the same spot, with a small Save button in
 * its corner; Ctrl/⌘+Enter saves, and Esc cancels. "Done" saves an edit in progress, then closes. A read-only note
 * (from a share link) shows the text as plain text, with no colours and only "Close": nothing there is saved.
 *
 * The box sits beside the note's badge and follows it while the page (or a panel) scrolls, staying inside the window.
 * It can be dragged by its header (the grip, the number and the status) or its frame, and keeps the person's move, on
 * top of where it follows the badge, for as long as it is open (not stored).
 *
 * Esc is the dismiss of whatever the box shows: it leaves the edit, or closes the note (`dismiss`, called by the
 * overlay's own key listener, which sees Escape first).
 */

import { commentForm, guardKeys } from "./comment";
import type { CommentField } from "./comment";
import { el } from "./dom";
import { gripFor, movable } from "./drag";
import type { Note } from "./notes";
import { colorOf, swatches } from "./palette";
import { ESCAPE_KEY, action, placeNear } from "./ui";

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
  const grip = gripFor(doc, "Move this box");
  const head = el<HTMLDivElement>(doc, "div", { className: "head" }, grip, dot, doc.createTextNode(`Note ${options.number}`));
  if (options.status) head.append(el(doc, "span", { className: "muted", textContent: options.status }));
  // The comment: a button that starts the edit (focusable, Enter works), or plain text when it can't be changed.
  const text = readOnly
    ? el<HTMLElement>(doc, "p", { className: "text" })
    : el<HTMLButtonElement>(doc, "button", { type: "button", className: "text", title: "Click to edit", onclick: () => startEdit() });
  // A comment is shown in the direction of its own text (the overlay's chrome stays left to right).
  text.dir = "auto";

  // Done keeps what was typed: it saves an edit in progress, then closes.
  const done = action(doc, readOnly ? "Close" : "Done", {
    kind: readOnly ? "quiet" : "primary",
    hint: "Esc",
    keys: ESCAPE_KEY,
    onclick() {
      form?.submit();
      options.onClose();
    },
  });
  const remove = action(doc, "Delete", { kind: "quiet", name: "danger", onclick: options.onDelete });
  const buttons = readOnly ? [done] : [remove, done];
  for (const button of buttons) guardKeys(button);
  const actions = el<HTMLDivElement>(doc, "div", { className: "actions" }, ...buttons);
  // The colours are made once, and keep their own pressed mark.
  const colors = swatches(doc, colorOf(note), options.onColor);

  const card = el<HTMLDivElement>(doc, "div", { className: "card" }, head);
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", `Note ${options.number}`);
  card.style.width = `${WIDTH}px`;
  const move = movable(card, { grip, handles: [head] });
  // Beside the badge, inside the window, plus the person's move: again whenever the box changes its height, the page
  // scrolls or the window is resized.
  const place = (): void => {
    placeNear(doc, card, options.near(), WIDTH);
    move.clamp();
  };

  /** The box with the comment (as text, or as the field while it is edited), the colours and the buttons. */
  function layout(comment: HTMLElement): void {
    card.replaceChildren(head, comment, ...(readOnly ? [] : [colors]), actions);
    // Esc leaves the box, but while the comment is edited it only cancels the edit: Done shows no key then.
    const editing = form !== undefined;
    done.querySelector("kbd")!.hidden = editing;
    if (editing) done.removeAttribute("aria-keyshortcuts");
    else done.setAttribute("aria-keyshortcuts", ESCAPE_KEY);
    place();
  }
  function show(): void {
    form?.destroy();
    form = undefined;
    text.textContent = note.comment || "(no comment)";
    text.classList.toggle("muted", !note.comment);
    layout(text);
  }
  function startEdit(): void {
    const leave = (): void => {
      show();
      text.focus();
    };
    form = commentForm({
      doc,
      value: note.comment,
      saveLabel: "Save",
      inline: { onGrow: place },
      onSave(comment) {
        options.onSave(comment);
        leave();
      },
      onCancel: leave,
    });
    layout(form.form);
    form.focus();
  }
  const paint = (): void => card.style.setProperty("--c", colorOf(note));
  paint();
  root.append(card);
  show();
  (readOnly ? done : text).focus({ preventScroll: true });
  let frame = 0;
  const onScroll = (): void => {
    if (!frame) frame = win.requestAnimationFrame(() => ((frame = 0), place()));
  };
  // Capturing: a panel's scroll does not bubble, but the window sees it.
  win.addEventListener("scroll", onScroll, { capture: true, passive: true });
  win.addEventListener("resize", onScroll, { passive: true });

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
      text.focus();
    },
    destroy() {
      if (frame) win.cancelAnimationFrame(frame);
      win.removeEventListener("scroll", onScroll, true);
      win.removeEventListener("resize", onScroll);
      move.destroy();
      card.remove();
    },
  };
}
