import { getBoxBounds, resolveBehavior, unionBounds, type DoodlDocument } from "@n-uf/doodl";
import type { AnnotationShape } from "@n-uf/doodl-react";

/** Turns the selected shapes of each page about their common middle, as one step of undo. `false`: there is nothing to turn. */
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
