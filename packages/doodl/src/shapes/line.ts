import type { HandleDef, LineShape, OrientedBox, Point, ShapeDef, ShapeInit } from "../contracts";
import { defineShape } from "../kernel/define";
import { isPoint, isShape, makeShape } from "./common/fields";
import { snapAngle } from "./common/snap-angle";
import { paint, strokeWidthOf, type Trace, type View } from "./common/paint";
import { boxAround, hitPath, pathBounds, pathOf, pathPoints, pointMap } from "./common/path";
import { svgOf } from "./common/svg";

const traceShaft =
  ({ start, end, control }: LineShape): Trace =>
  (path) => {
    path.moveTo(start.x, start.y);
    if (control) path.quadraticCurveTo(control.x, control.y, end.x, end.y);
    else path.lineTo(end.x, end.y);
  };

const boxOf = (shape: LineShape): OrientedBox => boxAround(pathPoints(traceShaft(shape), true));

/** Half of the angle between the two sides of a head. */
const HEAD_ANGLE = Math.PI / 6;

/** The heads, for a stroke of a width. Each is a stroke too: from one side to the tip, and to the other side. */
function headsOf({ start, end, control, startHead, endHead }: LineShape, width: number): readonly (readonly Point[])[] {
  const length = Math.min(4 + 4 * width, Math.hypot(end.x - start.x, end.y - start.y) / 2);
  const head = (kind: LineShape["endHead"], tip: Point, other: Point): Point[][] => {
    if (kind !== "arrow" || !length) return [];
    // (a bend that lies on the tip says nothing of its direction)
    const from = control && (control.x !== tip.x || control.y !== tip.y) ? control : other;
    const angle = Math.atan2(from.y - tip.y, from.x - tip.x);
    const side = (turn: number): Point => ({ x: tip.x + length * Math.cos(angle + turn), y: tip.y + length * Math.sin(angle + turn) });
    return [[side(HEAD_ANGLE), tip, side(-HEAD_ANGLE)]];
  };
  return [...head(startHead, start, end), ...head(endHead, end, start)];
}

const traceHeads =
  (shape: LineShape, width: number): Trace =>
  (path) => {
    for (const head of headsOf(shape, width)) head.forEach(({ x, y }, i) => path[i ? "lineTo" : "moveTo"](x, y));
  };

/** The line with its heads, in one stroke: where they meet, a colour that shines through is not painted twice. */
const trace =
  (shape: LineShape, width = strokeWidthOf(shape.style)): Trace =>
  (path) => {
    traceShaft(shape)(path);
    traceHeads(shape, width)(path);
  };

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

/** The middle of the line itself, where the handle for the bend is. */
const middleOf = ({ start, end, control }: LineShape): Point => {
  const x = (start.x + end.x) / 2;
  const y = (start.y + end.y) / 2;
  return control ? { x: (x + control.x) / 2, y: (y + control.y) / 2 } : { x, y };
};

/** A line, an arrow or a curve with one bend. Its handles are its ends and its middle. */
export const lineShape: ShapeDef<"line", LineShape> = /* @__PURE__ */ defineShape<"line", LineShape>({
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
  render,
  toSVG: (shape, svg) => svgOf(render, shape, svg),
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
});

/** A new line. */
export const createLine: (init: ShapeInit<LineShape>) => LineShape = (init) => makeShape("line", init);
