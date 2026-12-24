/**
 * An open note: the box that opens when a note's badge is clicked (or picked in the list). It shows the note's
 * number, colour dot and status and, at the right end of that header, Delete; then its comment and the colours. The comment is edited in place: clicking it (or
 * Enter on it, with the keyboard) turns it into a field in the same spot, which saves as it is typed (see `comment.ts`);
 * Esc, Ctrl/⌘+Enter or a press outside the field leaves the edit and keeps the text. The box itself is left with Esc (the
 * next one, after the edit) or a press outside it, which the overlay reads. A read-only note (from a share link) shows
 * the text as plain text, with no colours and "Close" in the place of Delete: nothing there is saved.
 *
 * The box sits beside the note's badge and follows it while the page (or a panel) scrolls, staying inside the window.
 * It can be dragged by its header (the grip, the number and the status) or its frame, and keeps the person's move, on
 * top of where it follows the badge, for as long as it is open (not stored).
 *
 * Esc is the dismiss of whatever the box shows: it leaves the edit, or closes the note (`dismiss`, called by the
 * overlay's own key listener, which sees Escape first).
 */

import { changedBesideComment, commentForm, guardKeys } from "./comment";
import type { CommentField } from "./comment";
import { el } from "./dom";
import { SCREEN_MARGIN, clampTo, gripFor, movable, viewportSize } from "./drag";
import type { Note } from "./notes";
import { colorOf, pressSwatch, swatches } from "./palette";
import { action, draftLine, placeNear } from "./ui";
import type { PeerDraft, Span } from "./ui";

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
  near(): { x: number; y: number; width: number; height: number } | undefined;
  /** Where the list of notes is, while it is open (viewport px): the box does not sit on it. */
  avoid?(): DOMRect | undefined;
  /** The part of the window's height for a box this high: all of it or, on a small screen, what the bars leave free. */
  span?(height: number): Span;
  /** The comment as it is typed (a moment after the last key): not a step of the history, see `history.retext`. */
  onSave(comment: string, leaving: boolean): void;
  /** The comment was changed elsewhere while it is edited here, and the person typed: see `CommentFormOptions.onElsewhere`. */
  onElsewhere?(kept: boolean, other: string): void;
  /** The person types in the comment, see `CommentFormOptions.onTyping`. */
  onTyping?(text: string | undefined): void;
  onColor(color: string): void;
  onDelete(): void;
  /** The box is to close (Esc outside an edit, or "Close" of a read-only note). */
  onClose(): void;
  /** Take the focus when the box opens (default true); a box that opens beside a selected mark leaves it where it is. */
  focus?: boolean;
  /** The edit of the comment ended (Esc, Ctrl/⌘+Enter, a press outside): the box is still there, but a route change that waited for the edit can be carried out. */
  onEditEnd?(): void;
}

export interface NoteView {
  /** True while the comment is being edited. */
  readonly editing: boolean;
  /** True while the comment is being edited and the person has typed in it. */
  readonly typed: boolean;
  /** The note changed (a new comment or colour): show it (in an edit, as `CommentField.take` says). */
  update(note: Note): void;
  /** Leave the edit and keep the text (Ctrl/⌘+Enter); nothing when the box is not editing. */
  submit(): void;
  /** What is said beside the number now ("not found", "page changed here", or nothing): it changes when the note is found again. */
  setStatus(text: string | undefined): void;
  /** What someone else is typing in this note now, or nothing. */
  setDraft(draft: PeerDraft | undefined): void;
  /** Save what is typed now, if it was not saved yet (the page is left); `force`: also a composition not ended (the note goes). */
  flush(force?: boolean): void;
  /** Esc: leave the edit, or close the note. */
  dismiss(): void;
  /** Place the box again (the list of notes opened, closed or changed). */
  place(): void;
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
  const head = el<HTMLDivElement>(doc, "div", { className: "head" }, grip, dot, el(doc, "span", { className: "name", textContent: `Note ${options.number}` }));
  // A long status shortens with an ellipsis (its full text is the title), so it never pushes the button out of the row.
  let status: HTMLElement | undefined;
  const showStatus = (text: string | undefined): void => {
    if (!text) {
      status?.remove();
      status = undefined;
      return;
    }
    if (!status) {
      status = el<HTMLElement>(doc, "span", { className: "muted" });
      // (Before the box's one button, at the right end of the header.)
      const last = head.querySelector("button");
      if (last) last.before(status);
      else head.append(status);
    }
    status.textContent = text;
    status.title = text;
  };
  showStatus(options.status);
  // The comment: a button that starts the edit (focusable, Enter works), or plain text when it can't be changed.
  const text = readOnly
    ? el<HTMLElement>(doc, "p", { className: "text" })
    : el<HTMLButtonElement>(doc, "button", { type: "button", className: "text", title: "Click to edit", onclick: () => startEdit() });
  // A comment is shown in the direction of its own text (the overlay's chrome stays left to right).
  text.dir = "auto";

  // The box is left with Esc or a press outside it. Its one button is at the right end of the header: Delete, or, for a
  // shared note, which is only read, Close. A press on it is a click (a button never starts a drag of the box).
  const close = action(doc, "Close", { kind: "quiet", name: "head-action", keys: "Escape", onclick: () => options.onClose() });
  close.title = "Close (Esc)";
  const remove = action(doc, "Delete", { kind: "quiet", name: "danger head-action", onclick: options.onDelete });
  const button = readOnly ? close : remove;
  guardKeys(button);
  head.append(button);
  // The colours are made once; `paint` shows which one the note has, also when it was changed elsewhere.
  const colors = swatches(doc, colorOf(note), options.onColor, "esc to finish");
  // (The tip is there while the text is being edited: Esc ends the edit then.)
  const escTip = colors.querySelector<HTMLElement>(".esc-tip")!;
  escTip.hidden = true;
  // A press on a dot does not take the focus from the field (the caret stays), and does not leave the edit: the click
  // that follows it picks the colour.
  colors.addEventListener("mousedown", (event) => event.preventDefault());

  const draft = draftLine(doc);
  const card = el<HTMLDivElement>(doc, "div", { className: "card" }, head);
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", `Note ${options.number}`);
  card.style.width = `${WIDTH}px`;
  const move = movable(card, {
    grip,
    handles: [head],
    // The person's move wins, but a box dropped on the list is pushed off it (see `pushOffList`).
    moved: (phase) => phase === "settled" && place(),
  });
  /** Is the box over the list of notes (`options.avoid`)? */
  const overlapsList = (list: DOMRect): boolean => {
    const c = card.getBoundingClientRect();
    return c.left < list.right && c.right > list.left && c.top < list.bottom && c.bottom > list.top;
  };
  /**
   * The list of notes keeps its place, and the box does not sit on it: first the other side of the pin, then to the
   * right or the left of it, and when none of those is clear of the list the box is clamped to the list's free side.
   * (A box the person moved stays where they put it.)
   */
  function clearOfList(near: { x: number; y: number; width: number; height: number } | undefined): void {
    const list = options.avoid?.();
    const shifted = move.shift();
    if (!list || shifted.x || shifted.y || !overlapsList(list)) return;
    const { width: vw, height: vh } = viewportSize(doc);
    const h = card.offsetHeight;
    const [from, to] = options.span?.(h) ?? [0, vh];
    const put = (left: number, top: number): void => {
      card.style.left = `${clampTo(left, SCREEN_MARGIN, vw - WIDTH - SCREEN_MARGIN)}px`;
      card.style.top = `${clampTo(top, from + SCREEN_MARGIN, to - h - SCREEN_MARGIN)}px`;
    };
    const here = card.getBoundingClientRect();
    if (near?.width) {
      const below = here.top >= near.y + near.height - 1;
      const tries: [number, number][] = [
        [here.left, below ? near.y - 8 - h : near.y + near.height + 8],
        [near.x + near.width + 8, near.y],
        [near.x - 8 - WIDTH, near.y],
      ];
      for (const [left, top] of tries) {
        put(left, top);
        if (!overlapsList(list)) return;
      }
    }
    if (list.right + 8 + WIDTH <= vw - SCREEN_MARGIN) put(list.right + 8, here.top);
    else if (list.left - 8 - WIDTH >= SCREEN_MARGIN) put(list.left - 8 - WIDTH, here.top);
    else put(here.left, list.top - 8 - h >= SCREEN_MARGIN ? list.top - 8 - h : list.bottom + 8);
  }
  /**
   * A box the person moved keeps the place they gave it, unless it sits on the list (they dropped it there, or the list
   * was dropped on it): then it is pushed off the list, the shortest way that keeps it on screen. When there is no such
   * way it stays where it is.
   */
  function pushOffList(): void {
    const list = options.avoid?.();
    const shifted = move.shift();
    if (!list || !(shifted.x || shifted.y) || !overlapsList(list)) return;
    const { width: vw, height: vh } = viewportSize(doc);
    const c = card.getBoundingClientRect();
    const pushes: [number, number][] = [
      [list.right + 8 - c.left, 0],
      [list.left - 8 - c.right, 0],
      [0, list.bottom + 8 - c.top],
      [0, list.top - 8 - c.bottom],
    ];
    const fits = ([dx, dy]: [number, number]): boolean =>
      c.left + dx >= SCREEN_MARGIN && c.right + dx <= vw - SCREEN_MARGIN && c.top + dy >= SCREEN_MARGIN && c.bottom + dy <= vh - SCREEN_MARGIN;
    const best = pushes.filter(fits).sort((a, b) => Math.abs(a[0]) + Math.abs(a[1]) - (Math.abs(b[0]) + Math.abs(b[1])))[0];
    if (best) move.shiftBy(best[0], best[1]);
  }
  // Beside the badge (not on the list of notes), inside the window, plus the person's move (not on the list either):
  // again whenever the box changes its height, the page scrolls, the list moves or changes, or the window is resized.
  const place = (): void => {
    const near = options.near();
    placeNear(doc, card, near, WIDTH, options.span?.(card.offsetHeight));
    clearOfList(near);
    move.clamp();
    pushOffList();
  };

  /** The box with the header, the comment (as text, or as the field while it is edited) and the colours. */
  function layout(comment: HTMLElement): void {
    card.replaceChildren(head, comment, draft.element, ...(readOnly ? [] : [colors]));
    place();
  }
  /** Leave the edit (what was typed is saved first), and show the text. */
  function show(): void {
    const wasEditing = form !== undefined;
    leaveOutside();
    form?.destroy();
    form = undefined;
    // (A comment of blanks only is none, as in the agent brief.)
    const none = note.comment.trim() === "";
    text.textContent = none ? "(no comment)" : note.comment;
    text.classList.toggle("muted", none);
    escTip.hidden = true;
    layout(text);
    // (Last: the overlay may take this box away in answer.)
    if (wasEditing) options.onEditEnd?.();
  }
  /** A press outside the field while it is edited leaves the edit (the press itself goes on to what it was on). */
  let stopWatching: (() => void) | undefined;
  function leaveOutside(): void {
    stopWatching?.();
    stopWatching = undefined;
  }
  function startEdit(): void {
    form = commentForm({
      doc,
      value: note.comment,
      inline: { onGrow: place },
      onChange: options.onSave,
      onElsewhere: (kept, other) => options.onElsewhere?.(kept, other),
      onTyping: (text) => options.onTyping?.(text),
    });
    escTip.hidden = false;
    layout(form.form);
    form.focus();
    const field = form.form;
    const onPress = (event: MouseEvent): void => {
      if (event.button !== 0) return;
      // The field, the colours and the box's own buttons (Delete, Close) take the press as it is: leaving the edit would
      // rebuild the box under the pointer and the click that follows would be lost.
      const path = event.composedPath();
      if (path.includes(field) || path.includes(colors) || path.some((node) => (node as Element).localName === "button" && card.contains(node as Node))) return;
      show();
    };
    win.addEventListener("mousedown", onPress, true);
    stopWatching = () => win.removeEventListener("mousedown", onPress, true);
  }
  const paint = (): void => {
    card.style.setProperty("--c", colorOf(note));
    pressSwatch(colors, colorOf(note));
  };
  paint();
  root.append(card);
  show();
  // (The focus goes to the comment, not to Delete; a read-only note has no comment to edit, so it goes to Close.)
  if (options.focus !== false) (readOnly ? close : text).focus({ preventScroll: true });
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
    get typed() {
      return form?.typed() ?? false;
    },
    update(next) {
      const was = note;
      note = next;
      paint();
      if (form) form.take(next.comment, changedBesideComment(was, next));
      else show();
    },
    submit() {
      if (!form) return;
      show();
      text.focus();
    },
    setStatus: showStatus,
    setDraft: draft.show,
    flush: (force) => form?.flush(force),
    place,
    dismiss() {
      if (!form) return options.onClose();
      show();
      text.focus();
    },
    destroy() {
      // What was typed is saved before the box goes.
      leaveOutside();
      form?.destroy();
      form = undefined;
      if (frame) win.cancelAnimationFrame(frame);
      win.removeEventListener("scroll", onScroll, true);
      win.removeEventListener("resize", onScroll);
      move.destroy();
      card.remove();
    },
  };
}
