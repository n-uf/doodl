/**
 * The history of one visit: what the person did to the notes of this page, one step each, so it can be undone and
 * done again. In memory only: a reload, or a route change to another path, starts it empty.
 *
 * A step is the notes before and after, as they are read (notes are never changed in place, so holding the arrays is
 * enough). One model serves every kind of change (add, delete, delete all, edit the comment, change the colour, move the
 * pin, move or resize a mark, re-anchor, import); the label says what the step did, for the button's name and for what
 * a screen reader is told ("Undo: delete note 3", "Undid: delete note 3").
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
  clear(): void;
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
    clear() {
      past.length = 0;
      future.length = 0;
    },
  };
}
