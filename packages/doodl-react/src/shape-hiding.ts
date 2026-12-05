/**
 * Take a shape off the canvas while its editor is open, and put it back, with
 * no undo step either way. The text editor hides the placed text it edits (the
 * canvas would draw it under the editor), so the whole edit is the one step of
 * `updateShapes`, or none when it is cancelled or nothing changed.
 *
 * It goes through the instance's `setShapes`, which makes no history. That
 * clears the selection, so the selection is saved and selected again on show.
 * The shape keeps its place in the stacking order, and is put back exactly as
 * it was (no bounds policy: text may sit past the page edge).
 */

import type { Doodl, DrawShape } from "@n-uf/doodl";

/** A shape taken off the canvas by `hideShape`: what `showShape` puts back */
export interface HiddenShape {
  shape: DrawShape;
  /** Where it was among all the instance's shapes */
  index: number;
  /** What was selected */
  selected: string[];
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
  withoutPolicy(doodl, () =>
    doodl.setShapes(all.filter((_, i) => i !== index))
  );
  return { shape: all[index]!, index, selected };
}

/** Put a hidden shape back where it was, as it was (no undo step), and the selection with it */
export function showShape(doodl: Doodl, hidden: HiddenShape): void {
  const all = doodl.getAllShapes();
  // (a host that put the shape back itself meanwhile keeps its own)
  if (!all.some((s) => s.id === hidden.shape.id)) {
    const next = [...all];
    next.splice(Math.min(hidden.index, next.length), 0, hidden.shape);
    withoutPolicy(doodl, () => doodl.setShapes(next));
  }
  const present = new Set(doodl.getAllShapes().map((s) => s.id));
  const selected = hidden.selected.filter((id) => present.has(id));
  if (selected.length) doodl.select(selected);
}
