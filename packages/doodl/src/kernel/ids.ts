import type { ShapeId } from "../contracts";

/** Ids per millisecond before the clock is moved on: what four base-36 digits hold. */
const MAX_PER_MS = 36 ** 4;

let lastTime = 0;
let count = 0;

const digits = (value: number, length: number): string => value.toString(36).padStart(length, "0");

/**
 * A new shape id. Ids made later compare greater, also within one millisecond and when the clock is
 * set back. The end is random, so two people who draw at one moment do not make one id.
 */
export function generateShapeId(): ShapeId {
  const now = Date.now();
  if (now > lastTime) {
    lastTime = now;
    count = 0;
  } else if (++count === MAX_PER_MS) {
    lastTime++;
    count = 0;
  }
  return digits(lastTime, 9) + digits(count, 4) + digits(Math.floor(Math.random() * 36 ** 8), 8);
}
