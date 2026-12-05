/**
 * The comment field, and the key guard every editable element in the overlay
 * uses.
 *
 * A key event from inside a shadow root reaches the page retargeted to the
 * host `div`, so a page's own shortcut ("/" to search, "s" to save) cannot tell
 * it came from a text field and would fire while someone types a comment. The
 * guard stops `keydown`, `keyup` and `keypress` from propagating past the
 * field, except Escape, which the overlay's own listener (on the window, in the
 * capture phase) has already handled by the time it could reach the field.
 *
 * That is the second line. The first is the overlay's own window capture
 * listeners, which call `stopImmediatePropagation` on these events while the
 * comment field is open. So a capture-phase shortcut on `document`, and a
 * window `keydown` listener the page added after the overlay was mounted,
 * never see them. A listener on the window runs first when it was registered
 * before the overlay's own: before `mount()` for `keydown`, before the field
 * opened for `keyup` and `keypress` (those two are attached only while the
 * field is open, so that an idle overlay has just the one `keydown` listener).
 * No code can run ahead of a listener that was there earlier.
 *
 * The same form is the box of a new note ("Discard" on the left, "Add note" on the right) and, inside an open
 * note, the box of an edit ("Cancel", "Save"): the dismiss is on the left and quiet, the main action on the right
 * and filled, each with the shortcut it has.
 *
 * The box of a new note has a header (a grip, the note's colour and its name) and moves by it, or by its frame (see
 * `drag.ts`); it sits beside the mark when it opens and the person's move is kept while it is open (not stored).
 */

import { gripFor, movable } from "./drag";
import { el } from "./dom";
import { ESCAPE_KEY, SEND_KEYS, action, isApple, placeNear, sendLabel } from "./ui";

export const MAX_COMMENT_CHARS = 2000;

/**
 * Stop an editable element's key events from reaching the page. Escape and Ctrl/⌘+Enter go on to the overlay's own
 * listener on its shadow root, which acts on them and stops them there (so they work with the shortcuts turned off,
 * when the overlay listens on no window).
 */
export function guardKeys(element: HTMLElement): void {
  const stop = (event: Event): void => {
    const { key, ctrlKey, metaKey } = event as KeyboardEvent;
    if (key === "Escape" || (key === "Enter" && (ctrlKey || metaKey) && event.type === "keydown")) return;
    event.stopPropagation();
  };
  element.addEventListener("keydown", stop);
  element.addEventListener("keyup", stop);
  element.addEventListener("keypress", stop);
}

export interface CommentFormOptions {
  doc: Document;
  /** What the field starts with (an edit); empty for a new note. */
  value?: string;
  /** The main action, on the right (default "Add note"); the dismiss, on the left, is "Discard". */
  saveLabel?: string;
  onSave(comment: string): void;
  onCancel(): void;
  /**
   * An edit in place (the open note): small Cancel (Esc) and Save buttons inside the field's bottom-right corner, and
   * a field that grows with what is typed (`onGrow` tells the caller it did). Cancel does what Esc does (`onCancel`).
   */
  inline?: { onGrow(): void };
}

export interface CommentField {
  /** Save with what is typed (what the main button does). */
  submit(): void;
  /** What is typed, trimmed. */
  value(): string;
  /** Put the cursor in the field. */
  focus(): void;
  /** The mark moved or was resized: the box goes beside its new place (a box that is not beside a mark does nothing). */
  follow(box: { x: number; y: number; width: number; height: number }): void;
  /** The form, for the caller to put on the page. */
  readonly form: HTMLFormElement;
  destroy(): void;
}

/** A form: the field, then Cancel (quiet, left, Esc) and Save (filled, right, Ctrl/⌘+Enter). Not on the page yet. */
export function commentForm(options: CommentFormOptions): CommentField {
  const { doc } = options;
  const apple = isApple(doc.defaultView as Window);
  const field = el<HTMLTextAreaElement>(doc, "textarea", {
    rows: options.inline ? 1 : 3,
    maxLength: MAX_COMMENT_CHARS,
    placeholder: "What should change here?",
    value: options.value ?? "",
  });
  field.setAttribute("aria-label", "Comment");
  // The overlay itself reads left to right on every page; what is typed takes the direction of its own text.
  field.dir = "auto";
  // Ctrl/Cmd+Enter is read by the overlay's own window listener (see overlay.ts), which sees the key first.
  guardKeys(field);

  const save = action(doc, options.saveLabel ?? "Add note", { kind: "primary", hint: sendLabel(apple), keys: SEND_KEYS, type: "submit" });
  const value = (): string => field.value.trim();
  const submit = (): void => options.onSave(value());
  const { inline } = options;
  guardKeys(save);
  // ("Cancel" for an edit in place: it drops the edit; "Discard" for a new note: it drops the mark.)
  const cancel = action(doc, inline ? "Cancel" : "Discard", { kind: "quiet", hint: "Esc", keys: ESCAPE_KEY, onclick: () => options.onCancel() });
  guardKeys(cancel);
  // Inline: the Save button sits in the field's corner, and the field is as tall as its text.
  const grow = (): void => {
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight + 2}px`;
    inline?.onGrow();
  };
  if (inline) field.oninput = grow;
  const form = el<HTMLFormElement>(
    doc,
    "form",
    {
      onsubmit: (event) => {
        event.preventDefault();
        submit();
      },
    },
    // Inline: in the field's corner, Cancel (quiet, Esc) then Save (filled), left to right, which is the tab order too.
    inline ? el(doc, "div", { className: "inline" }, field, el(doc, "div", { className: "corner" }, cancel, save)) : field,
    ...(inline ? [] : [el(doc, "div", { className: "actions" }, cancel, save)]),
  );
  return {
    form,
    submit,
    value,
    focus() {
      field.focus({ preventScroll: true });
      if (inline) grow();
    },
    follow() {},
    destroy: () => form.remove(),
  };
}

export interface CommentOptions extends CommentFormOptions {
  root: ShadowRoot;
  /** The note's box in viewport px: the field opens beside it. */
  box: { x: number; y: number; width: number; height: number };
  /** The note's colour: the frame and the focus ring take it. */
  color: string;
  /** The name in the header ("Note 4"). */
  title: string;
}

const WIDTH = 288;

/** Open the field beside a box, as a floating form, with the cursor in it. */
export function openCommentField(options: CommentOptions): CommentField {
  const { doc } = options;
  const win = doc.defaultView as Window;
  const made = commentForm(options);
  const { form } = made;
  form.className = "comment";
  form.setAttribute("aria-label", "Comment on this note");
  form.style.cssText = `width:${WIDTH}px`;
  form.style.setProperty("--c", options.color);
  // The header is what the box is moved by (with the grip, and the frame).
  const grip = gripFor(doc, "Move this box");
  const head = el<HTMLDivElement>(doc, "div", { className: "head" }, grip, el(doc, "i", { className: "dot" }), doc.createTextNode(options.title));
  form.prepend(head);
  options.root.append(form);
  const move = movable(form, { grip, handles: [head] });
  // Beside the mark, inside the window; the person's move is kept on top of that, and the window's size is minded again.
  let box = options.box;
  const place = (): void => {
    placeNear(doc, form, box, WIDTH);
    move.clamp();
  };
  place();
  win.addEventListener("resize", place, { passive: true });
  made.focus();
  return {
    ...made,
    follow(next) {
      box = next;
      place();
    },
    destroy() {
      win.removeEventListener("resize", place);
      move.destroy();
      made.destroy();
    },
  };
}
