/**
 * The boxes that are open on a note: the comment box of the note being written, and a note's own box (`ActiveView`). They
 * are where text is typed, so this is also what is asked to save it, who else types in those notes, and which notes have
 * their text in a box now and not on the page.
 */

import type { DraftComment } from "./addons";
import type { CommentBox } from "./comment";
import type { NotesLayer } from "./layer";
import type { NoteView } from "./note-view";
import type { PeerDraft } from "./ui";

/**
 * The box of a note that is there: an open note at rest (`view`: the overlay's state is `viewing`), or with the Select tool the
 * box of the selected note's mark (`select`: the same box, beside the mark, which it follows). One at a time, as the first is
 * only there while no notes are added, and the second only while they are.
 */
export interface ActiveView {
  kind: "view" | "select";
  /** The note it is for. */
  id: string;
  box: NoteView;
}

export interface Boxes {
  /** The id of the note being written: it is one of the notes already, and its comment box is open, or about to be. */
  writing: string | undefined;
  /** Its comment box. */
  comment: CommentBox | undefined;
  readonly view: ActiveView | undefined;
  /** The comment of a note is being edited, in its box or on the page (not the comment box of a new note). */
  readonly editing: boolean;
  openView(view: ActiveView): void;
  /** Close the note's box (`kind`: only if it is that one). What was typed in it is saved first. */
  closeView(kind?: ActiveView["kind"]): void;
  /** Close the comment box; the note stays. What was typed in it is saved first. */
  closeComment(): void;
  /** Save what is typed now, if it was not saved yet (`force`: also a composition not ended). */
  flush(force?: boolean): void;
  /** Place them again (the dock or the list moved). */
  place(): void;
  /** Has the person typed in this note's comment, in a field that is open? */
  isTypedIn(id: string): boolean;
  /** Show the notes' texts on the page as the switch says, but for the notes whose comment is in a box now. */
  showLabels(): void;
  /** What someone else (`key`) is typing now, or nothing. */
  setDraft(key: string, draft: (DraftComment & PeerDraft) | undefined): void;
  clearDrafts(): void;
  /** Show what others type, if anyone does: at the pins, and in the boxes that are open. */
  showDrafts(): void;
}

export interface BoxesOptions {
  layer: NotesLayer;
  /** "Show note text" is on. */
  textOn(): boolean;
  /** A note's box opened or closed. */
  onView(): void;
}

export function createBoxes({ layer, textOn, onView }: BoxesOptions): Boxes {
  let view: ActiveView | undefined;
  /** What each of the others types, by the person. */
  const drafts = new Map<string, DraftComment & PeerDraft>();
  const openIds = (): string[] => [boxes.writing, view?.id].filter((id): id is string => id !== undefined);

  /** (Of two who type in one note the one who began last is shown.) */
  function paintDrafts(): void {
    const byNote = new Map([...drafts.values()].map((draft) => [draft.noteId, draft]));
    boxes.comment?.setDraft(byNote.get(boxes.writing!));
    view?.box.setDraft(byNote.get(view.id));
    // (Not at the pin of a note whose box is open: it says so.)
    for (const id of openIds()) byNote.delete(id);
    layer.setDrafts(byNote);
  }
  function viewChanged(next: ActiveView | undefined): void {
    view = next;
    boxes.showLabels();
    boxes.showDrafts();
    onView();
  }

  const boxes: Boxes = {
    writing: undefined,
    comment: undefined,
    get view() {
      return view;
    },
    get editing() {
      return view?.box.editing === true || layer.labels.editing;
    },
    openView: viewChanged,
    closeView(kind) {
      if (!view || (kind && view.kind !== kind)) return;
      view.box.destroy();
      viewChanged(undefined);
    },
    closeComment() {
      boxes.comment?.destroy();
      boxes.comment = boxes.writing = undefined;
    },
    flush(force = false) {
      boxes.comment?.flush(force);
      view?.box.flush(force);
    },
    place() {
      view?.box.place();
      boxes.comment?.place();
    },
    isTypedIn(id) {
      const { edited } = layer.labels;
      return (id === boxes.writing && boxes.comment?.typed() === true) || (id === view?.id && view.box.typed) || (id === edited?.id && edited.typed);
    },
    showLabels: () => layer.setLabels(textOn(), new Set(openIds())),
    setDraft(key, draft) {
      if (draft) drafts.set(key, draft);
      else drafts.delete(key);
      paintDrafts();
    },
    clearDrafts() {
      drafts.clear();
      // (A note of the next page may have the id of one that was typed in, and would keep what its pin says.)
      paintDrafts();
    },
    showDrafts: () => void (drafts.size > 0 && paintDrafts()),
  };
  return boxes;
}
