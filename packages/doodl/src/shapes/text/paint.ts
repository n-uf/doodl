import type { ShapePainter, TextShape } from "../../contracts";
import type { View } from "../common/metrics";
import { type Mark, paint, type Tone, traceBox } from "../common/paint";
import { boxStroke, fontOf, type Layout, layoutOf, LINE_HEIGHT } from "./layout";

/** Letters stay readable where shapes are painted weaker: black ones, and all that are glass, have at least 4.5 to 1 on white. */
const LETTERS: Tone = { glass: "rgba(75,85,99,.9)", muted: 0.75 };

/** The letters. The canvas of `/export` reads the font as `fontOf` writes it, and knows the baseline `"middle"`. */
function lettersOf(shape: TextShape, { lines, first }: Layout): Mark {
  const { fontSize, textAlign = "left", lineHeight = LINE_HEIGHT } = shape;
  return (ctx, isStroke) => {
    ctx.font = fontOf(shape);
    ctx.textAlign = textAlign;
    ctx.textBaseline = "middle";
    lines.forEach((line, i) => ctx[isStroke ? "strokeText" : "fillText"](line, first.x, first.y + i * fontSize * lineHeight));
    return true;
  };
}

function render(ctx: CanvasRenderingContext2D, shape: TextShape, view: View): void {
  const layout = layoutOf(shape, view.measure);
  const { box } = shape;
  const radius = box?.cornerRadius ?? 0;
  const letters = lettersOf(shape, layout);
  paint(
    ctx,
    shape.style,
    view,
    layout.box,
    (pen) => {
      if (box) {
        const edge = traceBox(layout.box, radius);
        pen.fill(edge, box.fill ?? "none");
        if (boxStroke(shape)) pen.stroke(edge, { color: box.stroke, width: boxStroke(shape), dash: [] });
      }
      const strokeFirst = shape.style.paintOrder === "stroke-fill";
      if (strokeFirst) pen.stroke(letters, { tone: LETTERS });
      pen.fill(letters, shape.style.fill, LETTERS);
      if (!strokeFirst) pen.stroke(letters, { tone: LETTERS });
    },
    radius,
    "butt",
    "round"
  );
}

/** Paints a text, with the box behind it. */
export const textPainter: ShapePainter<"text", TextShape> = { type: "text", render };
