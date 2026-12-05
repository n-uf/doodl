/**
 * Take a shape off the canvas while its editor is open, and put it back, with
 * no undo step either way. The text editor hides the placed text it edits (the
 * canvas would draw it under the editor), so the whole edit is the one step of
 * `updateShapes`, or none when it is cancelled or nothing changed.
 *
 * It goes through the instance's `setShapes`, which makes no history. That
 * clears the selection, so the selection is saved and selected again on show.
 * The shape keeps its place in the stacking order (above the shape that was
 * below it), and is put back exactly as it was (no bounds policy: text may sit
 * past the page edge).
 *
 * If the shapes were replaced meanwhile (a `setShapes` or a load of another
 * drawing, which leaves none of the persisted shapes that were there), the
 * hidden shape belongs to the old drawing and is dropped: `showShape` returns
 * false. Temporary shapes (find matches, backdrops) never count, and a text
 * that was the only persisted shape is always kept.
 *
 * Known limit: an undo step that a host makes while the editor is open (any
 * call that pushes history, such as `addShape` or `updateShapes`) snapshots the
 * shapes without the hidden one, so undoing that step later removes it. The
 * proper fix is a hidden-ids concept in the core, a follow-up.
 */

import { isPersisted, type Doodl, type DrawShape } from "@n-uf/doodl";

/** A shape taken off the canvas by `hideShape`: what `showShape` puts back */
export interface HiddenShape {
  shape: DrawShape;
  /** Where it was among all the instance's shapes (the fallback for `below`) */
  index: number;
  /** The persisted shape just below it (null when it was the first): it goes back above this one */
  below: string | null;
  /** The other persisted shapes then: none of them left means the drawing was replaced */
  rest: string[];
  /** What was selected */
  selected: string[];
}

/**
 * `shapes` with the hidden shape back in its place, `shapes` itself when it is
 * already there (a host put it back), or null when the drawing was replaced
 * and the hidden shape no longer belongs to it.
 */
export function placeHiddenShape(
  shapes: DrawShape[],
  hidden: HiddenShape
): DrawShape[] | null {
  // The drawing is its persisted shapes: a find match or a backdrop (temporary,
  // they come and go while a note is edited) says nothing about it. When there
  // were other persisted shapes and none of them is left, the drawing was
  // replaced. When the text was the only one nothing can tell, and a person's
  // text is never dropped on a guess: it stays.
  if (
    hidden.rest.length &&
    !shapes.some((s) => isPersisted(s.behavior) && hidden.rest.includes(s.id))
  ) {
    return null;
  }
  if (shapes.some((s) => s.id === hidden.shape.id)) return shapes;
  const below = hidden.below
    ? shapes.findIndex((s) => s.id === hidden.below)
    : -1;
  const at =
    below >= 0
      ? below + 1
      : hidden.below
        ? Math.min(hidden.index, shapes.length)
        : 0;
  return [...shapes.slice(0, at), hidden.shape, ...shapes.slice(at)];
}

/** Run `fn` with the bounds policy off: loading must not move a shape */
function withoutPolicy(doodl: Doodl, fn: () => void): void {
  const policy = doodl.getBoundsPolicy();
  doodl.setBoundsPolicy("allow");
  try {
    fn();
  } finally {
    doodl.setBoundsPolicy(policy);
  }
}

/** Take the shape off the canvas (no undo step). Null when the instance has no such shape. */
export function hideShape(doodl: Doodl, id: string): HiddenShape | null {
  const all = doodl.getAllShapes();
  const index = all.findIndex((s) => s.id === id);
  if (index < 0) return null;
  const selected = doodl.getSelectedIds();
  // The persisted shapes only: a temporary shape (a search match) is not part of the drawing
  const persisted = doodl.getShapes().map((s) => s.id);
  const at = persisted.indexOf(id);
  withoutPolicy(doodl, () =>
    doodl.setShapes(all.filter((_, i) => i !== index))
  );
  return {
    shape: all[index]!,
    index,
    below: at > 0 ? persisted[at - 1]! : null,
    rest: persisted.filter((p) => p !== id),
    selected,
  };
}

/**
 * Put a hidden shape back where it was, as it was (no undo step), and the
 * selection with it. False when the drawing was replaced meanwhile: the shape
 * is dropped, not carried into the new drawing.
 */
export function showShape(doodl: Doodl, hidden: HiddenShape): boolean {
  const all = doodl.getAllShapes();
  const next = placeHiddenShape(all, hidden);
  if (!next) return false;
  if (next !== all) withoutPolicy(doodl, () => doodl.setShapes(next));
  const present = new Set(doodl.getAllShapes().map((s) => s.id));
  const selected = hidden.selected.filter((id) => present.has(id));
  if (selected.length) doodl.select(selected);
  return true;
}
