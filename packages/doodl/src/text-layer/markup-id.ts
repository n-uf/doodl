import type { ShapeId } from "../contracts";

let lastTime = 0;
let turn = 0;

/**
 * An id for a new markup, greater than every one made before it. (The kernel's `generateShapeId` promises
 * the same. The text layer knows a document only by its interface, so it cannot ask for that one yet.)
 */
export const newMarkupId = (): ShapeId => {
  const now = Math.max(Date.now(), lastTime);
  turn = now === lastTime ? turn + 1 : 0;
  lastTime = now;
  const random = Math.floor(Math.random() * 36 ** 6).toString(36);
  return `shape-${now}-${turn.toString(36).padStart(4, "0")}${random.padStart(6, "0")}`;
};
