import type { Bounds, OrientedBox, ShapeDef, ShapeInit, ShapeStyle, TextMarkupShape, TransformOp } from "../contracts";
import { defineShape } from "../kernel/define";
import { unionBounds } from "../kernel/geometry";
import { DEFAULT_STYLE, HIGHLIGHT_STYLE } from "../kernel/styles";
import { movePoint } from "./common/box";
import { isNumber, isPoint, isShape, makeShape } from "./common/fields";
import { paint, paintedBounds, strokeWidthOf, traceBox, type Trace, type View } from "./common/paint";
import { boxAround, pointMap } from "./common/path";
import { svgOf } from "./common/svg";

const toBox = ({ x, y, width, height }: Bounds): OrientedBox => ({ cx: x + width / 2, cy: y + height / 2, width, height, rotation: 0 });

const boxOf = ({ rects }: TextMarkupShape): OrientedBox => toBox(unionBounds(rects) ?? { x: 0, y: 0, width: 0, height: 0 });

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

/** The boxes stay upright, as text does: a turn takes their middle along and leaves them as they are. */
function transform(shape: TextMarkupShape, op: TransformOp): TextMarkupShape {
  const box = boxOf(shape);
  const center = { x: box.cx, y: box.cy };
  const to = op.kind === "rotate" ? movePoint(center, op) : center;
  const move = pointMap(op.kind === "rotate" ? { kind: "translate", dx: to.x - center.x, dy: to.y - center.y } : op.kind === "resizeOBB" ? { ...op, box: { ...op.box, rotation: 0 } } : op, box);
  return {
    ...shape,
    rects: shape.rects.map(({ x, y, width, height }) => {
      const { cx, cy, width: w, height: h } = boxAround([move({ x, y }), move({ x: x + width, y: y + height })]);
      return { x: cx - w / 2, y: cy - h / 2, width: w, height: h };
    }),
  };
}

/** A highlight, underline, strikeout or squiggly line on the text of a page. */
export const textMarkupShape: ShapeDef<"text-markup", TextMarkupShape> = /* @__PURE__ */ defineShape<"text-markup", TextMarkupShape>({
  type: "text-markup",
  capabilities: { rotatable: false, resizable: false },
  getOBB: boxOf,
  getAABB: (shape) => paintedBounds(shape.style, boxOf(shape), shape.kind === "highlight" ? 0 : strokeWidthOf(shape.style) / 2),
  /** The text of each box is the markup, also where only a line is painted. */
  hitTest: ({ rects }, { x, y }, tolerance) =>
    rects.some((rect) => x >= rect.x - tolerance && x <= rect.x + rect.width + tolerance && y >= rect.y - tolerance && y <= rect.y + rect.height + tolerance)
      ? { hit: true, part: "fill" }
      : { hit: false },
  applyTransform: transform,
  render,
  toSVG: (shape, svg) => svgOf(render, shape, svg),
  validate: (raw): raw is TextMarkupShape =>
    isShape<TextMarkupShape>(
      raw,
      "text-markup",
      [],
      ({ kind, rects, text }) =>
        ["highlight", "underline", "strikeout", "squiggly"].includes(kind) &&
        typeof text === "string" &&
        Array.isArray(rects) &&
        rects.every((rect: Bounds) => isPoint(rect) && isNumber(rect.width) && isNumber(rect.height) && rect.width >= 0 && rect.height >= 0)
    ),
});

/** The drawing style's stroke, for a line on the text. */
const LINE_STYLE: ShapeStyle = /* @__PURE__ */ (() => ({ ...DEFAULT_STYLE, fill: "none" }))();

/** A new text markup. */
export const createTextMarkup: (init: ShapeInit<TextMarkupShape>) => TextMarkupShape = (init) =>
  makeShape("text-markup", init, init.kind === "highlight" ? HIGHLIGHT_STYLE : LINE_STYLE);
