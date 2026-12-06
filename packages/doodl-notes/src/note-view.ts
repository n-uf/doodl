/**
 * An open note: the box that opens when a note's badge is clicked (or picked in the list). It shows the note's
 * number, colour dot and status, its comment, the colours, and Delete, Adjust mark and Done. The comment is edited in place:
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
import { SCREEN_MARGIN, clampTo, gripFor, movable, viewportSize } from "./drag";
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
  near(): { x: number; y: number; width: number; height: number } | undefined;
  /** Where the list of notes is, while it is open (viewport px): the box does not sit on it. */
  avoid?(): DOMRect | undefined;
  onSave(comment: string): void;
  onColor(color: string): void;
  onDelete(): void;
  onClose(): void;
  /** "Adjust mark" (left of Done): select the note's mark to move or resize it. Without it the button is not there. */
  onAdjust?(): void;
  /** Take the focus when the box opens (default true); a box that opens beside a selected mark leaves it where it is. */
  focus?: boolean;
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
  const adjust = options.onAdjust && !readOnly ? action(doc, "Adjust mark", { name: "adjust", onclick: options.onAdjust }) : undefined;
  const buttons = readOnly ? [done] : [remove, ...(adjust ? [adjust] : []), done];
  for (const button of buttons) guardKeys(button);
  const actions = el<HTMLDivElement>(doc, "div", { className: "actions" }, ...buttons);
  // The colours are made once, and keep their own pressed mark.
  const colors = swatches(doc, colorOf(note), options.onColor);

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
    const put = (left: number, top: number): void => {
      card.style.left = `${clampTo(left, SCREEN_MARGIN, vw - WIDTH - SCREEN_MARGIN)}px`;
      card.style.top = `${clampTo(top, SCREEN_MARGIN, vh - h - SCREEN_MARGIN)}px`;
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
    placeNear(doc, card, near, WIDTH);
    clearOfList(near);
    move.clamp();
    pushOffList();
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
    // (A comment of blanks only is none, as in the agent brief.)
    const none = note.comment.trim() === "";
    text.textContent = none ? "(no comment)" : note.comment;
    text.classList.toggle("muted", none);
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
  if (options.focus !== false) (readOnly ? done : text).focus({ preventScroll: true });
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
    place,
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
