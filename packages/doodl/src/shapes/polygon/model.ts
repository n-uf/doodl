import type { HandleDef, Point, PolygonShape, ShapeModel } from "../../contracts";
import { isPoint, isShape } from "../common/fields";
import { hitPath, pathBounds, pathOf, pointMap } from "../common/path-geometry";
import { boxOf, trace } from "./outline";

const MIN_VERTICES = 3;

/** The handle `v2` is the third vertex, `m2` the middle of the side after it. */
const parseHandle = ({ points }: PolygonShape, id: string): { readonly isMiddle: boolean; readonly index: number } | null => {
  const index = Number(id.slice(1));
  return /^[vm]\d+$/.test(id) && index < points.length ? { isMiddle: id[0] === "m", index } : null;
};

/** A closed polygon, without how it is painted. */
export const polygonModel: ShapeModel<"polygon", PolygonShape> = {
  type: "polygon",
  capabilities: { rotatable: true, resizable: true, editModes: ["vertex"] },
  getOBB: boxOf,
  getAABB: (shape) => pathBounds(shape.style, trace(shape), shape.points, true),
  hitTest: (shape, point, tolerance) => hitPath(pathOf(shape, trace(shape)), point, shape.style, true, tolerance),
  applyTransform: (shape, op) => ({ ...shape, points: shape.points.map(pointMap(op, boxOf(shape))) }),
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
};
