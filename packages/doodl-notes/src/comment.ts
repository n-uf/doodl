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
 */

export const MAX_COMMENT_CHARS = 2000;

/** Stop an editable element's key events from reaching the page (Escape excepted). */
export function guardKeys(element: HTMLElement): void {
  const stop = (event: Event): void => {
    if ((event as KeyboardEvent).key === "Escape") return;
    event.stopPropagation();
  };
  element.addEventListener("keydown", stop);
  element.addEventListener("keyup", stop);
  element.addEventListener("keypress", stop);
}

export interface CommentOptions {
  doc: Document;
  root: ShadowRoot;
  /** The note's box in viewport px: the field opens beside it. */
  box: { x: number; y: number; width: number; height: number };
  onSave(comment: string): void;
  onCancel(): void;
}

export interface CommentField {
  /** Save the note with what is typed (what the Add note button does). */
  submit(): void;
  destroy(): void;
}

const WIDTH = 288;
const GAP = 8;
const HEIGHT = 150;

export function openCommentField(options: CommentOptions): CommentField {
  const { doc, root, box } = options;
  const win = doc.defaultView as Window;
  const vw = doc.documentElement.clientWidth || win.innerWidth;
  const vh = doc.documentElement.clientHeight || win.innerHeight;

  const form = doc.createElement("form");
  form.className = "comment";
  form.setAttribute("aria-label", "Comment on this note");
  const left = Math.max(GAP, Math.min(vw - WIDTH - GAP, box.x));
  const below = box.y + box.height + GAP;
  const top = below + HEIGHT <= vh ? below : Math.max(GAP, box.y - GAP - HEIGHT);
  form.style.left = `${left}px`;
  form.style.top = `${top}px`;
  form.style.width = `${WIDTH}px`;

  const field = doc.createElement("textarea");
  field.rows = 3;
  field.maxLength = MAX_COMMENT_CHARS;
  field.placeholder = "What should change here?";
  field.setAttribute("aria-label", "Comment");
  // Ctrl/Cmd+Enter is read by the overlay's own window listener (see overlay.ts), which sees the key first.
  guardKeys(field);

  const actions = doc.createElement("div");
  actions.className = "actions";
  const save = doc.createElement("button");
  save.type = "submit";
  save.textContent = "Add note";
  const cancel = doc.createElement("button");
  cancel.type = "button";
  cancel.textContent = "Discard";
  for (const button of [save, cancel]) guardKeys(button);
  cancel.addEventListener("click", () => options.onCancel());
  actions.append(save, cancel);
  form.append(field, actions);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    options.onSave(field.value.trim());
  });

  root.append(form);
  field.focus({ preventScroll: true });

  return {
    submit: () => options.onSave(field.value.trim()),
    destroy: () => form.remove(),
  };
}
