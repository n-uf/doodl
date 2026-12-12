/**
 * The history of one visit: what the person did to the notes of this page, one step each, so it can be undone and
 * done again. In memory only: a reload, or a route change to another path, starts it empty.
 *
 * A step is the notes before and after, as they are read (notes are never changed in place, so holding the arrays is
 * enough). One model serves every kind of change (add, delete, delete all, edit the text shown on the page, change the
 * colour, move the pin, move or resize a mark, re-anchor, import); the label says what the step did, for the button's
 * name and for what a screen reader is told ("Undo: delete note 3", "Undid: delete note 3").
 *
 * What is typed in a comment box is not a step: the field has its own undo. So that no step brings back a text that was
 * typed over, `retext` writes the typed text into the steps that hold the same note with the old one (see there).
 *
 * Pure data: no DOM.
 */

import type { Note } from "./notes";

export interface Step {
  /** What the step did, in a few lower-case words: "add note 4", "delete note 3", "delete all notes". */
  label: string;
  /** The person's own notes before the step, and after it. */
  before: readonly Note[];
  after: readonly Note[];
  /** The id of the note whose text the step edited on the page (not typed in a comment box): the step keeps its own earlier text through `retext`. */
  edit?: string;
}

/** The most steps kept: the oldest go first. */
export const HISTORY_LIMIT = 100;

export interface History {
  /** A new step: what could be done again is gone. */
  record(step: Step): Step;
  /** The step to undo, or nothing. */
  peekUndo(): Step | undefined;
  /** The step to redo, or nothing. */
  peekRedo(): Step | undefined;
  /** Take the step to undo off, and make it the next to redo. */
  undo(): Step | undefined;
  /** Take the step to redo off, and make it the next to undo. */
  redo(): Step | undefined;
  /**
   * Every step that holds the note `id` holds it as `note` from now on (its mark was moved or its colour picked while the
   * box of a new note was open: still the step that added it, and no other step takes the note back as it was).
   */
  amend(id: string, note: Note): void;
  /**
   * A note's comment was typed over (`from` to `to`, no step): the notes of the steps around now that hold it with `from`
   * take `to`, so undoing or redoing another step leaves the typed text, and redoing an add or undoing a delete brings the
   * note back with it. It goes outward from now and stops, each way, at the first step that changed that note's comment
   * (an edit of the text on the page): that step keeps its own text, and what it undoes goes back to what it had.
   */
  retext(id: string, from: string, to: string): void;
  /**
   * Notes were put in or taken out by someone else (an add-on), over the notes with the ids `known`: every step takes
   * that in, before and after, so undoing a step of one's own leaves the others' changes. A step with nothing left goes.
   */
  rebase(put: readonly Note[], remove: readonly string[], known: ReadonlySet<string>): void;
  clear(): void;
}

/** The note `id` in `list` with another comment, when it has `from`. `stop`: it has another one (the run ends here). */
function retexted(list: readonly Note[], id: string, from: string, to: string): { list: readonly Note[]; stop: boolean } {
  const at = list.findIndex((note) => note.id === id);
  if (at < 0) return { list, stop: false };
  if (list[at]!.comment !== from) return { list, stop: list[at]!.comment !== to };
  const next = [...list];
  next[at] = { ...list[at]!, comment: to };
  return { list: next, stop: false };
}

/** Did this step edit the text of the note `id` on the page? */
const editsText = (step: Step, id: string): boolean => step.edit === id;

/** `list` with `added` put in by the time each note was made, so everyone in a session numbers the notes the same way. */
export function inOrder(list: readonly Note[], added: readonly Note[]): Note[] {
  const before = (a: Note, b: Note): boolean => a.createdAt < b.createdAt || (a.createdAt === b.createdAt && a.id < b.id);
  // (One walk over both: an add-on can bring a page full of notes at once, and every step of the history takes them in.)
  const waiting = [...added].sort((a, b) => (before(a, b) ? -1 : before(b, a) ? 1 : 0));
  const next: Note[] = [];
  let at = 0;
  for (const note of list) {
    while (at < waiting.length && before(waiting[at]!, note)) next.push(waiting[at++]!);
    next.push(note);
  }
  return [...next, ...waiting.slice(at)];
}

export function createHistory(limit = HISTORY_LIMIT): History {
  const past: Step[] = [];
  const future: Step[] = [];
  return {
    record(step) {
      past.push(step);
      if (past.length > limit) past.shift();
      future.length = 0;
      return step;
    },
    peekUndo: () => past[past.length - 1],
    peekRedo: () => future[future.length - 1],
    undo() {
      const step = past.pop();
      if (step) future.push(step);
      return step;
    },
    redo() {
      const step = future.pop();
      if (step) past.push(step);
      return step;
    },
    amend(id, note) {
      const swap = (list: readonly Note[]): readonly Note[] => (list.some((item) => item.id === id) ? list.map((item) => (item.id === id ? note : item)) : list);
      for (const step of [...past, ...future]) {
        step.before = swap(step.before);
        step.after = swap(step.after);
      }
    },
    retext(id, from, to) {
      if (from === to) return;
      // Backwards from now: each step's later state, then its earlier one.
      for (let at = past.length - 1; at >= 0; at--) {
        const step = past[at]!;
        if (editsText(step, id)) {
          // The edit keeps its own text before it; its later text follows what was typed (so redoing it brings back the last text).
          step.after = retexted(step.after, id, from, to).list;
          break;
        }
        const after = retexted(step.after, id, from, to);
        if (after.stop) break;
        step.after = after.list;
        const before = retexted(step.before, id, from, to);
        if (before.stop) break;
        step.before = before.list;
      }
      // Forwards from now: the steps that could be redone, the next one first.
      for (let at = future.length - 1; at >= 0; at--) {
        const step = future[at]!;
        if (editsText(step, id)) {
          step.before = retexted(step.before, id, from, to).list;
          break;
        }
        const before = retexted(step.before, id, from, to);
        if (before.stop) break;
        step.before = before.list;
        const after = retexted(step.after, id, from, to);
        if (after.stop) break;
        step.after = after.list;
      }
    },
    rebase(put, remove, known) {
      const gone = new Set(remove);
      const fresh = new Map(put.map((note) => [note.id, note]));
      const added = put.filter((note) => !known.has(note.id));
      const moved = (list: readonly Note[]): readonly Note[] => {
        const kept = list.filter((note) => !gone.has(note.id)).map((note) => fresh.get(note.id) ?? note);
        if (added.length === 0) return kept;
        const ids = new Set(list.map((note) => note.id));
        return inOrder(kept, added.filter((note) => !ids.has(note.id)));
      };
      for (const steps of [past, future]) {
        for (const step of steps) [step.before, step.after] = [moved(step.before), moved(step.after)];
        // A step that does nothing any more (its note was changed over, or is gone) is none.
        const left = steps.filter(({ before, after }) => before.length !== after.length || before.some((note, at) => note !== after[at]));
        steps.splice(0, steps.length, ...left);
      }
    },
    clear() {
      past.length = 0;
      future.length = 0;
    },
  };
}
