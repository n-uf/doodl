import type { OrientedBox, Point, ShapeModel, TextMeasurer, TextShape, TransformOp } from "../../contracts";
import { normalizeAngle, rotatePoint } from "../../kernel/geometry";
import { hitBox, movePoint, transformBox } from "../common/box-geometry";
import { isNumber, isShape } from "../common/fields";
import { paintedBounds, strokeWidthOf } from "../common/metrics";
import { boxStroke, layoutOf } from "./layout";

/**
 * A resize sets the width the words wrap at, and the letters grow only as far as both sides do, so they are
 * never squeezed. The top left corner of the text goes to the new box's; but where the bottom edge is the one that
 * stays (its top is dragged) and the text is as high as it was, the bottom left one does, and the text stays too.
 */
function transform(shape: TextShape, op: TransformOp, measure?: TextMeasurer): TextShape {
  if (op.kind === "translate" || op.kind === "rotate") {
    const turn = op.kind === "rotate" && { rotation: normalizeAngle((shape.rotation ?? 0) + op.deltaRad) };
    return { ...shape, ...movePoint(shape, op), ...turn };
  }
  const { box } = layoutOf(shape, measure);
  const target = transformBox(box, op);
  const growY = target.height / box.height;
  const growX = box.width ? target.width / box.width : growY;
  // (letters do not get smaller than 1)
  const grow = Math.max(growY > 1 ? Math.max(1, Math.min(growX, growY)) : growY, Math.min(1 / shape.fontSize, 1));
  const padding = (shape.box?.padding ?? 0) * grow;
  const isEven = shape.maxWidth === undefined && Math.abs(growX - grow) < 1e-6;
  const next: TextShape = {
    ...shape,
    fontSize: shape.fontSize * grow,
    rotation: target.rotation,
    ...(shape.box?.padding && { box: { ...shape.box, padding } }),
    ...(!isEven && { maxWidth: Math.max(target.width - 2 * padding, 1) }),
  };
  const after = layoutOf(next, measure).box;
  /** Where the new box's bottom edge is, down from the old one's, as the old box is turned. */
  const bottom = rotatePoint({ x: target.cx, y: target.cy }, { x: box.cx, y: box.cy }, -box.rotation).y - box.cy + (target.height - box.height) / 2;
  const side = op.kind === "resizeOBB" && Math.abs(bottom) < 1e-6 && Math.abs(after.height - box.height) < 1e-6 ? 1 : -1;
  const corner = ({ cx, cy, width, height, rotation }: OrientedBox): Point =>
    rotatePoint({ x: cx - width / 2, y: cy + (side * height) / 2 }, { x: cx, y: cy }, rotation);
  const from = corner(after);
  const to = corner(target);
  return { ...next, x: next.x + to.x - from.x, y: next.y + to.y - from.y };
}

/** Text of one or more lines, without how it is painted. */
export const textModel: ShapeModel<"text", TextShape> = {
  type: "text",
  capabilities: { rotatable: true, resizable: true, editModes: ["text"] },
  getOBB: (shape, measure) => layoutOf(shape, measure).box,
  getAABB: (shape, measure) =>
    paintedBounds(shape.style, layoutOf(shape, measure).box, Math.max(strokeWidthOf(shape.style), boxStroke(shape)) / 2),
  /** All of its box is the text, also between the letters. */
  hitTest: (shape, point, tolerance, measure) => hitBox({ fill: "#000", stroke: "none" }, layoutOf(shape, measure).box, point, tolerance),
  applyTransform: transform,
  validate: (raw): raw is TextShape =>
    isShape<TextShape>(
      raw,
      "text",
      ["x", "y", "fontSize"],
      ({ text, fontSize, fontFamily, maxWidth = 0, lineHeight = 1, box = {} }) =>
        typeof text === "string" &&
        typeof fontFamily === "string" &&
        fontSize > 0 &&
        isNumber(maxWidth) &&
        maxWidth >= 0 &&
        isNumber(lineHeight) &&
        lineHeight > 0 &&
        !!box &&
        typeof box === "object"
    ),
};
