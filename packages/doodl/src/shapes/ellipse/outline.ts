import type { EllipseShape, OrientedBox } from "../../contracts";

export const boxOf = ({ cx, cy, rx, ry, rotation = 0 }: EllipseShape): OrientedBox => ({
  cx,
  cy,
  width: 2 * Math.abs(rx),
  height: 2 * Math.abs(ry),
  rotation,
});
