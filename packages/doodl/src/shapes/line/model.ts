import type { HandleDef, LineShape, Point, ShapeModel } from "../../contracts";
import { isPoint, isShape } from "../common/fields";
import { strokeWidthOf } from "../common/metrics";
import { hitPath, pathBounds, pathOf, pointMap } from "../common/path-geometry";
import { snapAngle } from "../common/snap-angle";
import { boxOf, headsOf, trace, traceShaft } from "./outline";

/** The middle of the line itself, where the handle for the bend is. */
const middleOf = ({ start, end, control }: LineShape): Point => {
  const x = (start.x + end.x) / 2;
  const y = (start.y + end.y) / 2;
  return control ? { x: (x + control.x) / 2, y: (y + control.y) / 2 } : { x, y };
};

/** A line, an arrow or a curve with one bend, without how it is painted. */
export const lineModel: ShapeModel<"line", LineShape> = {
  type: "line",
  capabilities: { rotatable: true, resizable: true, boxHandles: false },
  getOBB: boxOf,
  // (a mitred tip goes out by twice as much: a head's angle is 60 degrees)
  getAABB: (shape) => pathBounds(shape.style, trace(shape), [], false, strokeWidthOf(shape.style) / (shape.style.strokeLineJoin === "miter" ? 1 : 2)),
  hitTest(shape, point, tolerance) {
    const { style } = shape;
    const shaft = hitPath(pathOf(shape, traceShaft(shape)), point, style, false, tolerance);
    if (shaft.hit) return shaft;
    const heads = headsOf(shape, strokeWidthOf(style)).map((head) => hitPath(head.map((at) => ({ ...at, at: 0 })), point, style, false, tolerance));
    return heads.find(({ hit }) => hit) ?? shaft;
  },
  applyTransform(shape, op) {
    const move = pointMap(op, boxOf(shape));
    return { ...shape, start: move(shape.start), end: move(shape.end), ...(shape.control && { control: move(shape.control) }) };
  },
  getHandles: (shape): readonly HandleDef[] => [
    { id: "start", point: shape.start, kind: "vertex" },
    { id: "end", point: shape.end, kind: "vertex" },
    { id: "control", point: middleOf(shape), kind: shape.control ? "control" : "midpoint" },
  ],
  applyHandle(shape, handleId, { x, y }, { shift }) {
    const { start, end } = shape;
    const to = (fixed: Point): Point => (shift ? snapAngle(fixed, { x, y }) : { x, y });
    if (handleId === "start") return { ...shape, start: to(end) };
    if (handleId === "end") return { ...shape, end: to(start) };
    // The control point that takes the middle of the curve to the pointer.
    return handleId === "control" ? { ...shape, control: { x: 2 * x - (start.x + end.x) / 2, y: 2 * y - (start.y + end.y) / 2 } } : shape;
  },
  /** The bend goes, and the line is straight. */
  deleteHandle({ control, ...straight }, handleId) {
    return handleId === "control" && control ? straight : null;
  },
  validate: (raw): raw is LineShape =>
    isShape<LineShape>(raw, "line", [], ({ start, end, control }) => isPoint(start) && isPoint(end) && (control === undefined || isPoint(control))),
};
