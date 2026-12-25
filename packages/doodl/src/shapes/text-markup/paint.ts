import type { ShapePainter, TextMarkupShape } from "../../contracts";
import { toBox } from "../../kernel/geometry";
import { strokeWidthOf, type Trace, type View } from "../common/metrics";
import { paint, traceBox } from "../common/paint";
import { boxOf } from "./outline";

/** The lines under or through the text of each box, for a stroke of a width. */
const traceLines =
  ({ kind, rects }: TextMarkupShape, stroke: number): Trace =>
  (path) => {
    for (const { x, y, width, height } of rects) {
      if (kind === "squiggly") {
        const wave = Math.min(Math.max(height / 6, 2 * stroke), height / 2);
        const count = Math.max(Math.round(width / wave), 1);
        const step = width / count;
        // (a curve goes half as far out as its control point)
        const base = y + height - (wave / 2 + stroke) / 2;
        path.moveTo(x, base);
        for (let i = 0; i < count; i++) path.quadraticCurveTo(x + (i + 0.5) * step, base + (i % 2 ? wave : -wave) / 2, x + (i + 1) * step, base);
      } else {
        const at = kind === "underline" ? y + height - stroke / 2 : y + height * 0.55;
        path.moveTo(x, at);
        path.lineTo(x + width, at);
      }
    }
  };

const traceRects =
  ({ rects }: TextMarkupShape): Trace =>
  (path) => {
    for (const rect of rects) traceBox(toBox(rect), Math.min(rect.height * 0.15, 3))(path);
  };

function render(ctx: CanvasRenderingContext2D, shape: TextMarkupShape, view: View): void {
  const { style, kind } = shape;
  if (kind === "highlight" && view.markupRenderer) {
    view.markupRenderer(ctx, shape, { scale: 1, ...view });
    return;
  }
  paint(ctx, style, view, boxOf(shape), (pen) => {
    if (kind === "highlight") pen.fill(traceRects(shape));
    else pen.stroke(traceLines(shape, strokeWidthOf(style, view)));
  });
}

/** Paints a highlight, underline, strikeout or squiggly line. */
export const textMarkupPainter: ShapePainter<"text-markup", TextMarkupShape> = { type: "text-markup", render };
