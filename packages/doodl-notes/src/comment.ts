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
 * The same field is the box of a new note and, inside an open note, the box of an edit. It has no buttons: what is
 * typed is saved as it is typed (`onChange`, a moment after the last key, and at once when the field closes or the page
 * is left: `flush`), and the box is left with Escape, Ctrl/⌘+Enter or a click outside, which are the overlay's to read.
 * Its keys are told to a screen reader as the field's description.
 *
 * The box of a new note has a header (a grip, the note's colour and its name) and moves by it, or by its frame (see
 * `drag.ts`); it sits beside the mark when it opens and the person's move is kept while it is open (not stored).
 */

import { gripFor, movable } from "./drag";
import { el } from "./dom";
import type { Note } from "./notes";
import { pressSwatch, swatches } from "./palette";
import { clearOf, draftLine, isApple, placeNear } from "./ui";
import type { PeerDraft } from "./ui";

export const MAX_COMMENT_CHARS = 2000;

/** How long after the last key what is typed is saved. */
export const COMMENT_SAVE_DELAY_MS = 300;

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
  /**
   * What was typed, trimmed, a moment after the last key (and once more when the field closes or `flush` is called), only
   * when it differs from what was saved last. Never while an IME composition is going on. The field itself is not touched.
   * `leaving`: the page is being left (`pagehide`), so the caller writes it to storage at once.
   */
  onChange(comment: string, leaving: boolean): void;
  /**
   * The comment was changed elsewhere and the person had typed here, so one text takes the place of the other (see `take`).
   * `kept`: theirs stays in the field, and `other` is the new one it is saved over. Else the field shows the new one now,
   * and `other` is what they had typed.
   */
  onElsewhere?(kept: boolean, other: string): void;
  /** The person types: the text as it is in the field at each key, and undefined when they stopped a while ago or left the field. */
  onTyping?(text: string | undefined): void;
  /** An edit in place (the open note): the field grows with what is typed (`onGrow` tells the caller it did). */
  inline?: { onGrow(): void };
}

export interface CommentField {
  /**
   * Save what is typed now, if it was not saved yet (the box closes, or the page is left). An IME composition that is
   * not ended is not text yet, so it is not saved, unless `force` (the note or the overlay goes).
   */
  flush(force?: boolean): void;
  /** What is typed, trimmed. */
  value(): string;
  /** True once the person has typed in the field (and what they typed is what it shows). */
  typed(): boolean;
  /**
   * The note's comment was changed elsewhere (an add-on). The last one to write wins:
   * - What the person typed and is not saved yet stays in the field, and is saved over the new comment.
   * - What was saved already gives way to it, however long the box stays open: the field shows the new comment.
   * - Except for a text typed over here that comes with another change of the note (`more`): someone changed the note's
   *   colour before they had the new text, and the old one came along. So what was typed is saved over it. When such a
   *   text comes back alone, someone meant it (they took their own words back), and it is shown like any other.
   *
   * During an IME composition the field is left alone: all this is settled when the composition ends.
   */
  take(comment: string, more?: boolean): void;
  /** Put the cursor in the field. */
  focus(): void;
  /** The mark moved or was resized: the box goes beside its new place (a box that is not beside a mark does nothing). */
  follow(box: { x: number; y: number; width: number; height: number }): void;
  /** The form, for the caller to put on the page. */
  readonly form: HTMLFormElement;
  destroy(): void;
}

/** Put another text in a field, with the caret kept: at the end when it was there, so typing goes on after the new text. */
export function swapText(field: HTMLTextAreaElement, text: string): void {
  const { selectionStart, selectionEnd, value } = field;
  const atEnd = selectionStart === value.length;
  field.value = text;
  if (atEnd) field.setSelectionRange(text.length, text.length);
  else field.setSelectionRange(selectionStart, selectionEnd);
}

/** Is anything else than the comment different between these two states of a note? (The order of the fields says nothing.) */
export function changedBesideComment(was: Note, now: Note): boolean {
  const rest = (note: Note): string =>
    JSON.stringify({ ...note, comment: "" }, (_key, value: unknown) =>
      typeof value === "object" && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value,
    );
  return was !== now && rest(was) !== rest(now);
}

/** How many of the texts a field had are remembered (see `CommentField.take`). */
const PAST_TEXTS = 50;

/** Someone who has not pressed a key for this long is not typing any more. */
export const TYPING_REST_MS = 2000;

/** Tells of what is typed in a field, and once that it ended: when the typing rests, and when the field goes (`end`). */
export function typingTeller(win: Window, tell: (text: string | undefined) => void): { typed(text: string): void; end(): void } {
  let rest: number | undefined;
  const end = (): void => {
    if (rest === undefined) return;
    win.clearTimeout(rest);
    rest = undefined;
    tell(undefined);
  };
  return {
    typed(text) {
      win.clearTimeout(rest);
      rest = win.setTimeout(end, TYPING_REST_MS);
      tell(text);
    },
    end,
  };
}

let described = 0;

/** A form with the field, saved as it is typed. Not on the page yet. */
export function commentForm(options: CommentFormOptions): CommentField {
  const { doc } = options;
  const win = doc.defaultView as Window;
  const { inline } = options;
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
  // There is no button to say how to leave: the keys are the field's description, and what is typed is kept.
  const control = isApple(win) ? "Command" : "Control";
  const note = el<HTMLSpanElement>(doc, "span", {
    className: "sr",
    id: `doodl-notes-keys-${++described}`,
    textContent: `${inline ? "Escape stops editing" : "Escape closes this box"}, and so does ${control}+Enter. What you type is saved as you type.`,
  });
  field.setAttribute("aria-describedby", note.id);

  const value = (): string => field.value.trim();
  /** The comment the note has, as far as this field knows: what was handed to `onChange` last, or came from elsewhere since. */
  let saved = value();
  let timer: number | undefined;
  let composing = false;
  let typed = false;
  /** The comments the person typed over here. */
  const past = new Set<string>();
  /** What came from elsewhere during a composition (see `take`). */
  let held: { comment: string; more: boolean } | undefined;
  const flush = (leaving = false): void => {
    if (timer !== undefined) win.clearTimeout(timer);
    timer = undefined;
    const now = value();
    if (now === saved && !leaving) return;
    if (now !== saved) {
      // (A composition is saved before its end: what came during it is written over, and the person is told.)
      settle();
      past.add(saved);
      if (past.size > PAST_TEXTS) past.delete(past.values().next().value!);
    }
    // (A page that is left tells the caller even when nothing changed: the caller's own save may be waiting.)
    saved = now;
    options.onChange(now, leaving);
  };
  // The page is left: nothing typed is lost. (Capturing, so it runs before the overlay's own save for the same event.)
  const onHide = (): void => flush(true);
  win.addEventListener("pagehide", onHide, true);
  const later = (): void => {
    if (timer !== undefined) win.clearTimeout(timer);
    // (An IME composition is saved when it ends.)
    timer = composing ? undefined : win.setTimeout(flush, COMMENT_SAVE_DELAY_MS);
  };
  // The field is as tall as its text when it is an edit in place.
  const grow = (): void => {
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight + 2}px`;
    inline?.onGrow();
  };
  /** The comment is `comment` now, changed elsewhere: which text the field has, see `CommentField.take`. */
  function took(comment: string, more: boolean): void {
    const theirs = comment.trim();
    const was = saved;
    if (theirs === was) return;
    const mine = value();
    saved = theirs;
    if (theirs === mine) return;
    if (mine !== was || (typed && more && past.has(theirs))) {
      // (What is in the field differs from what is saved now, so it is saved.)
      later();
      options.onElsewhere?.(true, comment);
      return;
    }
    swapText(field, comment);
    if (inline) grow();
    if (!typed) return;
    typed = false;
    options.onElsewhere?.(false, mine);
  }
  function settle(): void {
    const came = held;
    held = undefined;
    if (came) took(came.comment, came.more);
  }
  const typing = options.onTyping && typingTeller(win, options.onTyping);
  field.addEventListener("input", () => {
    typed = true;
    if (inline) grow();
    later();
    typing?.typed(field.value);
  });
  field.addEventListener("compositionstart", () => (composing = true));
  field.addEventListener("compositionend", () => {
    composing = false;
    settle();
    later();
  });
  const form = el<HTMLFormElement>(doc, "form", { onsubmit: (event) => event.preventDefault() }, field, note);
  return {
    form,
    // (Asked for from outside: the document is read, a note is deleted. An IME composition that is not ended is not text yet.)
    flush: (force = false) => (!force && composing ? undefined : flush()),
    value,
    typed: () => typed,
    take(comment, more = false) {
      if (composing) held = { comment, more: more || held?.more === true };
      else took(comment, more);
    },
    focus() {
      field.focus({ preventScroll: true });
      if (inline) grow();
    },
    follow() {},
    destroy() {
      flush();
      // (Closed in a composition that changed nothing: what came during it is taken in now, as at its end.)
      composing = false;
      settle();
      flush();
      // (Last: what was typed is saved first, so the others have the text when they hear that the typing ended.)
      typing?.end();
      win.removeEventListener("pagehide", onHide, true);
      form.remove();
    },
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
  /** A colour was picked in the row of dots under the field (the same row an open note's box has): this note takes it. */
  onColor(color: string): void;
  /** Where the standing bar or the list of notes is (viewport px), when it is there: the field does not sit on it. */
  avoid?(): DOMRect | undefined;
}

export interface CommentBox extends CommentField {
  /** The note took this colour: the frame, the header dot and the focus ring follow. */
  recolor(color: string): void;
  /** Place the box again (the dock moved, turned or changed size). */
  place(): void;
  /** What someone else is typing in this note now, or nothing. */
  setDraft(draft: PeerDraft | undefined): void;
}

const WIDTH = 288;

/** Open the field beside a box, as a floating form, with the cursor in it. */
export function openCommentField(options: CommentOptions): CommentBox {
  const { doc } = options;
  const win = doc.defaultView as Window;
  const made = commentForm(options);
  const { form } = made;
  form.className = "comment";
  form.setAttribute("aria-label", "Comment on this note");
  form.style.cssText = `width:${WIDTH}px`;
  form.style.setProperty("--c", options.color);
  // The colours: the row an open note's box has, under the field. A press on a dot keeps the caret in the field (the
  // button takes no focus from a mouse press); Tab reaches the dots after the field.
  const colors = swatches(
    doc,
    options.color,
    (color) => {
      form.style.setProperty("--c", color);
      options.onColor(color);
    },
    "esc to close",
  );
  colors.addEventListener("mousedown", (event) => event.preventDefault());
  for (const swatch of colors.querySelectorAll<HTMLElement>("button")) guardKeys(swatch);
  const draft = draftLine(doc);
  form.append(draft.element, colors);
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
    // (Off the standing bar or the list; a box the person moved keeps the place they gave it.)
    const moved = move.shift();
    if (!moved.x && !moved.y) clearOf(doc, form, options.avoid?.());
    move.clamp();
  };
  place();
  win.addEventListener("resize", place, { passive: true });
  made.focus();
  return {
    ...made,
    recolor(color) {
      form.style.setProperty("--c", color);
      pressSwatch(colors, color);
    },
    place,
    setDraft: draft.show,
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
