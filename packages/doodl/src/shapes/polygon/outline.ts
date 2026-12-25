import type { OrientedBox, PolygonShape } from "../../contracts";
import type { Trace } from "../common/metrics";
import { boxAround } from "../common/path-points";

export const boxOf = ({ points }: PolygonShape): OrientedBox => boxAround(points);

export const trace =
  ({ points }: PolygonShape): Trace =>
  (path) => {
    points.forEach(({ x, y }, i) => path[i ? "lineTo" : "moveTo"](x, y));
    path.closePath();
  };
