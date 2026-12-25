/** What can be done with the place of the selected shapes: each call is one step of undo, or none and `false`. */
import { getBoxBounds, resolveBehavior, unionBounds, type DoodlDocument } from "@n-uf/doodl";
import type { AnnotationShape } from "@n-uf/doodl-react";
import type { ArrangeAction } from "./types";

/** Turns the selected shapes of each page about their common middle. `false`: there is nothing to turn. */
export function rotateSelection(doc: DoodlDocument<AnnotationShape>, deltaRad: number): boolean {
  const { schema } = doc;
  const turned = [...doc.getSelection().byPage.values()].flatMap((ids) => {
    const shapes = ids.flatMap((id) => {
      const shape = doc.getShape(id);
      const canTurn = shape && !shape.locked && resolveBehavior(shape.behavior).editable && schema.getDef(shape.type)?.capabilities?.rotatable !== false;
      return canTurn ? [shape] : [];
    });
    // (by their boxes: what is painted has a shadow or an outline on one side)
    const around = unionBounds(shapes.map((shape) => getBoxBounds(schema.getDef(shape.type)!.getOBB(shape))));
    if (!around) return [];
    const origin = { x: around.x + around.width / 2, y: around.y + around.height / 2 };
    return shapes.map((shape) => schema.transform(shape, { kind: "rotate", origin, deltaRad }));
  });
  return !!turned.length && doc.transact("Rotate", (tx) => turned.forEach((shape) => tx.update(shape.id, () => shape)), { origin: "user" }) !== null;
}

/** `false`, and no step of undo: nothing is selected that could go there, or it is there already. */
export function applyArrangeAction(doc: DoodlDocument<AnnotationShape>, action: ArrangeAction): boolean {
  if (action === "rotateLeft" || action === "rotateRight") return rotateSelection(doc, (action === "rotateLeft" ? -1 : 1) * (Math.PI / 2));
  // (the pages are another object once a shape has changed or moved)
  const before = doc.getSnapshot().pages;
  doc[action](doc.getSelection().ids);
  return doc.getSnapshot().pages !== before;
}
