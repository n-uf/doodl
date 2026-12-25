import type { OrientedBox, RectShape } from "../../contracts";

export const boxOf = ({ x, y, width, height, rotation = 0 }: RectShape): OrientedBox => ({
  cx: x + width / 2,
  cy: y + height / 2,
  width: Math.abs(width),
  height: Math.abs(height),
  rotation,
});
