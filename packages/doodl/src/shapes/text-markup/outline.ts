import type { OrientedBox, TextMarkupShape } from "../../contracts";
import { toBox, unionBounds } from "../../kernel/geometry";

export const boxOf = ({ rects }: TextMarkupShape): OrientedBox => toBox(unionBounds(rects) ?? { x: 0, y: 0, width: 0, height: 0 });
