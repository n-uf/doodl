import type { FreehandShape, ShapeModel } from "../../contracts";
import { isNumber, isPoint, isShape } from "../common/fields";
import { strokeWidthOf } from "../common/metrics";
import { hitPath, pathBounds, pathOf, pointMap } from "../common/path-geometry";
import { boxOf, pressedWidth, trace } from "./outline";

/** A stroke of a pen, without how it is painted. */
export const freehandModel: ShapeModel<"freehand", FreehandShape> = {
  type: "freehand",
  capabilities: { rotatable: true, resizable: true },
  getOBB: boxOf,
  getAABB(shape) {
    const { style, points, closed, pressures = [] } = shape;
    const halfWidth = pressedWidth(shape);
    const widest = halfWidth ? strokeWidthOf(style) * (0.1 + 0.8 * Math.max(...pressures)) : undefined;
    return pathBounds(style, trace(shape), shape.pathMode === "linear" && !halfWidth ? points : [], closed, widest);
  },
  hitTest: (shape, point, tolerance) =>
    hitPath(pathOf(shape, trace(shape)), point, shape.style, shape.closed, tolerance, pressedWidth(shape) ?? undefined),
  applyTransform: (shape, op) => ({ ...shape, points: shape.points.map(pointMap(op, boxOf(shape))) }),
  validate: (raw): raw is FreehandShape =>
    isShape<FreehandShape>(
      raw,
      "freehand",
      [],
      ({ points, pressures, closed }) =>
        Array.isArray(points) &&
        points.every(isPoint) &&
        typeof closed === "boolean" &&
        (pressures === undefined || (Array.isArray(pressures) && pressures.every(isNumber)))
    ),
};
