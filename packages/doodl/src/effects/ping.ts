import type { Bounds, Point } from "../contracts";
import { BLUE, grow, rgba, strokeOutline, type TargetAnimation } from "./draw";
import { isStill } from "./motion";

/** The point at a way along the edge of a box, clockwise from its top left corner. */
function pointOnEdge({ x, y, width, height }: Bounds, way: number): Point {
  let rest = way % (2 * (width + height));
  if (rest < width) return { x: x + rest, y };
  rest -= width;
  if (rest < height) return { x: x + width, y: y + rest };
  rest -= height;
  if (rest < width) return { x: x + width - rest, y: y + height };
  return { x, y: y + height - (rest - width) };
}

/** Rounds the shape goes, and the longest tail as a part of one round. */
const LAPS = 1.5;
const TAIL = 0.4;
/** The tail is painted in this many pieces, fainter and thinner to its end. */
const PIECES = 30;
const POINTS_PER_PIECE = 4;

/** A light runs around the shape. */
export const ping: TargetAnimation = {
  duration: 1200,
  color: BLUE,
  render(ctx, frame) {
    const { t, bounds, color, scale } = frame;
    if (isStill(frame)) return strokeOutline(ctx, frame, 3, 2, 0.8 * (1 - t));
    const box = grow(bounds, 3 / scale);
    const round = 2 * (box.width + box.height);
    const head = (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2) * LAPS * round;
    // At the end the tail runs into the head, and the light goes out.
    const left = 1 - t ** 3;
    const tail = Math.max(0, head - TAIL * round * left);
    const light = Math.min(1, t / 0.06, left / 0.08);
    const count = PIECES * POINTS_PER_PIECE;
    const points = Array.from({ length: count + 1 }, (_, i) => pointOnEdge(box, tail + ((head - tail) * i) / count));
    const strokePoints = (from: number, to: number): void => {
      ctx.beginPath();
      for (const { x, y } of points.slice(from, to + 1)) ctx.lineTo(x, y);
      ctx.stroke();
    };
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.lineWidth = 5 / scale;
    ctx.strokeStyle = rgba(color, light * 0.15);
    ctx.shadowColor = rgba(color, light * 0.3);
    ctx.shadowBlur = 12;
    strokePoints(0, count);
    for (let piece = 0; piece < PIECES; piece++) {
      const near = (piece / PIECES) ** 3;
      const alpha = light * (0.12 + near * 0.88);
      ctx.lineWidth = (1.2 + near * 1.3) / scale;
      ctx.strokeStyle = rgba(color, alpha);
      ctx.shadowColor = rgba(color, alpha * 0.6);
      ctx.shadowBlur = 2 + near * 6;
      strokePoints(piece * POINTS_PER_PIECE, (piece + 1) * POINTS_PER_PIECE);
    }
    const { x, y } = points[count]!;
    const [r, g, b] = color;
    ctx.fillStyle = rgba([Math.min(255, r + 80), Math.min(255, g + 60), Math.min(255, b + 40)], light);
    ctx.shadowColor = rgba(color, light * 0.8);
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(x, y, 2.2 / scale, 0, 2 * Math.PI);
    ctx.fill();
  },
};
