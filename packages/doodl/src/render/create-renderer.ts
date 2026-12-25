import type { AnyShapePainter, PaintedBy, ShapeRenderer } from "../contracts";
import { indexByType } from "../kernel/by-type";
import { paintInPage, paintLoop } from "../kernel/paint-loop";

/**
 * Shows shapes and does nothing else with them: for a page that is only looked at, or that loads its editor later. It
 * paints what `createSchema` of the same shapes paints. Two painters of one type are an error, and a shape of a type
 * that has none is not painted.
 */
export function createRenderer<const TPainters extends readonly AnyShapePainter[]>(painters: TPainters): ShapeRenderer<PaintedBy<TPainters[number]>> {
  const byType = indexByType<AnyShapePainter>(painters);
  const getPainter: ShapeRenderer["getPainter"] = (type) => byType.get(type);
  const render: ShapeRenderer["render"] = (ctx, shapes, options) => paintLoop(ctx, shapes, getPainter, options);
  return {
    painters,
    getPainter,
    render,
    paint: (ctx, shapes, { offset, ...look } = {}) => paintInPage(ctx, look, offset, () => render(ctx, shapes, look)),
  };
}
