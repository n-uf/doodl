import type { HandleDef, OrientedBox, Point, PolygonShape, ShapeDef, ShapeInit } from "../contracts";
import { defineShape } from "../kernel/define";
import { isPoint, isShape, makeShape } from "./common/fields";
import { paint, type Trace, type View } from "./common/paint";
import { boxAround, hitPath, pathBounds, pathOf, pointMap } from "./common/path";
import { svgOf } from "./common/svg";

const MIN_VERTICES = 3;

const boxOf = ({ points }: PolygonShape): OrientedBox => boxAround(points);

const trace =
  ({ points }: PolygonShape): Trace =>
  (path) => {
    points.forEach(({ x, y }, i) => path[i ? "lineTo" : "moveTo"](x, y));
    path.closePath();
  };

const render = (ctx: CanvasRenderingContext2D, shape: PolygonShape, view: View): void =>
  paint(ctx, shape.style, view, boxOf(shape), (pen) => {
    pen.fill(trace(shape));
    pen.stroke(trace(shape));
  });

/** The handle `v2` is the third vertex, `m2` the middle of the side after it. */
const parseHandle = ({ points }: PolygonShape, id: string): { readonly isMiddle: boolean; readonly index: number } | null => {
  const index = Number(id.slice(1));
  return /^[vm]\d+$/.test(id) && index < points.length ? { isMiddle: id[0] === "m", index } : null;
};

/** A closed polygon. Its vertices are its handles in vertex mode. */
export const polygonShape: ShapeDef<"polygon", PolygonShape> = /* @__PURE__ */ defineShape<"polygon", PolygonShape>({
  type: "polygon",
  capabilities: { rotatable: true, resizable: true, editModes: ["vertex"] },
  getOBB: boxOf,
  getAABB: (shape) => pathBounds(shape.style, trace(shape), shape.points, true),
  hitTest: (shape, point, tolerance) => hitPath(pathOf(shape, trace(shape)), point, shape.style, true, tolerance),
  applyTransform: (shape, op) => ({ ...shape, points: shape.points.map(pointMap(op, boxOf(shape))) }),
  render,
  toSVG: (shape, svg) => svgOf(render, shape, svg),
  getHandles({ points }, editMode) {
    if (editMode !== "vertex") return [];
    const middle = (point: Point, i: number): Point => {
      const next = points[(i + 1) % points.length]!;
      return { x: (point.x + next.x) / 2, y: (point.y + next.y) / 2 };
    };
    // (vertices first: on a short side one lies over the middle)
    return [
      ...points.map((point, i): HandleDef => ({ id: `v${i}`, point, kind: "vertex" })),
      ...points.map((point, i): HandleDef => ({ id: `m${i}`, point: middle(point, i), kind: "midpoint" })),
    ];
  },
  applyHandle(shape, handleId, { x, y }) {
    const handle = parseHandle(shape, handleId);
    if (!handle) return shape;
    const points = [...shape.points];
    points.splice(handle.index + Number(handle.isMiddle), handle.isMiddle ? 0 : 1, { x, y });
    return { ...shape, points };
  },
  deleteHandle(shape, handleId) {
    const handle = parseHandle(shape, handleId);
    if (!handle || handle.isMiddle || shape.points.length <= MIN_VERTICES) return null;
    return { ...shape, points: shape.points.filter((_, i) => i !== handle.index) };
  },
  validate: (raw): raw is PolygonShape =>
    isShape<PolygonShape>(raw, "polygon", [], ({ points }) => Array.isArray(points) && points.length >= MIN_VERTICES && points.every(isPoint)),
});

/** A new polygon. */
export const createPolygon: (init: ShapeInit<PolygonShape>) => PolygonShape = (init) => makeShape("polygon", init);
