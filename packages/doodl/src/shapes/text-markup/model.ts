import type { Bounds, ShapeModel, TextMarkupShape, TransformOp } from "../../contracts";
import { movePoint } from "../common/box-geometry";
import { isNumber, isPoint, isShape } from "../common/fields";
import { paintedBounds, strokeWidthOf } from "../common/metrics";
import { pointMap } from "../common/path-geometry";
import { boxAround } from "../common/path-points";
import { boxOf } from "./outline";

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

/** A highlight, underline, strikeout or squiggly line, without how it is painted. */
export const textMarkupModel: ShapeModel<"text-markup", TextMarkupShape> = {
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
};
