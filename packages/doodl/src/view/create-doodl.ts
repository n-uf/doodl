import type { AnyShapeDef, DoodlInstance, DoodlOptions, ShapeOf } from "../contracts";
import { createDocument } from "../kernel/document";
import { createSchema } from "../kernel/schema";
import { mountView } from "./mount-view";

/** The one page of the document. */
const PAGE = "main";

/**
 * A document of one page and its view, in one call.
 *
 * The page has no size, so shapes may reach over the edge of the canvas. `doc.setPage("main", size)`
 * gives it one, and `boundsPolicy` holds from then on.
 */
export function createDoodl<const TDefs extends readonly AnyShapeDef[]>(
  canvas: HTMLCanvasElement,
  options: DoodlOptions<TDefs>
): DoodlInstance<ShapeOf<TDefs[number]>> {
  const { shapes, initialShapes, readOnly, ...rest } = options;
  const doc = createDocument({ ...rest, readOnly, schema: createSchema(shapes), pages: [{ id: PAGE, shapes: initialShapes }] });
  // (`readOnly` is the document's: the view's own would stay when the document's is taken away)
  const view = mountView(doc, canvas, { ...rest, pageId: PAGE });
  return {
    doc,
    view,
    destroy() {
      view.destroy();
      doc.destroy();
    },
  };
}
