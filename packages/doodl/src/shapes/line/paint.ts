import type { LineShape, ShapePainter } from "../../contracts";
import { strokeWidthOf, type View } from "../common/metrics";
import { paint } from "../common/paint";
import { boxOf, trace, traceHeads, traceShaft } from "./outline";

function render(ctx: CanvasRenderingContext2D, shape: LineShape, view: View): void {
  const { style } = shape;
  const width = strokeWidthOf(style, view);
  paint(
    ctx,
    style,
    view,
    boxOf(shape),
    (pen) => {
      // (a head is never dashed)
      if (style.strokeDash?.length) {
        pen.stroke(traceShaft(shape));
        pen.stroke(traceHeads(shape, width), { dash: [] });
      } else pen.stroke(trace(shape, width));
    },
    0,
    "round",
    "round"
  );
}

/** Paints a line, with its heads. */
export const linePainter: ShapePainter<"line", LineShape> = { type: "line", render };
