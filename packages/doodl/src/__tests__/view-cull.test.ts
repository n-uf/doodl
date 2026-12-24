/** What a view leaves out because it is not in sight: never something that reaches into it, at any scale. */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Bounds, ShapeStyle } from "../contracts";
import { createRect } from "../shapes/rect";
import { anyShape, halfWide, type Painted, paintedBy, schema, type StandardShape, TYPES } from "../shapes/__tests__/harness";
import { cullShapes } from "../view/paint-shapes";

const isKept = (shape: StandardShape, clip: Bounds, scale: number, minStrokePx?: number): boolean =>
  cullShapes(schema, [shape], clip, { scale, minStrokePx }, (one) => schema.bounds(one, halfWide)).length === 1;

/** A page of 1000 by 1000 CSS pixels at a scale. */
const windowAt = (scale: number): Bounds => ({ x: 0, y: 0, width: 1000 / scale, height: 1000 / scale });

/** The box around everything a mark puts on the page, its shadow too (device pixels are CSS pixels here). */
function reachOf({ op, parts, state }: Painted, scale: number): Bounds {
  const half = op === "stroke" ? (state.lineWidth as number) / 2 : 0;
  const points = parts.flat();
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  const [dx, dy, shadowBlur] = [state.shadowOffsetX, state.shadowOffsetY, state.shadowBlur] as [number, number, number];
  // (a blur is seen to about its size)
  const blur = shadowBlur / scale;
  const hasShadow = state.shadowColor !== "transparent";
  const low = (values: readonly number[], offset: number): number => Math.min(...values) - half + (hasShadow ? Math.min(offset / scale - blur, 0) : 0);
  const high = (values: readonly number[], offset: number): number => Math.max(...values) + half + (hasShadow ? Math.max(offset / scale + blur, 0) : 0);
  const x = low(xs, dx);
  const y = low(ys, dy);
  return { x, y, width: high(xs, dx) - x, height: high(ys, dy) - y };
}

const anyLook: fc.Arbitrary<ShapeStyle> = fc.record(
  {
    fill: fc.constantFrom("#123456", "none"),
    stroke: fc.constantFrom("#123456", "none"),
    strokeWidth: fc.double({ min: 0.5, max: 80, noNaN: true }),
    screenSpaceStroke: fc.boolean(),
    strokeAlign: fc.constantFrom("center" as const, "outside" as const, "inside" as const),
    shadow: fc.record({ color: fc.constant("#000"), blur: fc.integer({ min: 0, max: 150 }), offsetX: fc.integer({ min: -200, max: 200 }), offsetY: fc.integer({ min: -200, max: 200 }) }),
    outline: fc.record({
      stroke: fc.constant("#f00"),
      strokeWidth: fc.integer({ min: 1, max: 60 }),
      offset: fc.integer({ min: 0, max: 60 }),
      glow: fc.record({ color: fc.constant("#0f0"), blur: fc.integer({ min: 0, max: 100 }) }),
      style: fc.constantFrom("ring" as const, "corner-bracket" as const),
    }),
  },
  { requiredKeys: ["fill", "stroke"] }
);

describe("what is not in sight", () => {
  it.each(TYPES)("is no %s that reaches into the view with its stroke, its outline or its shadow", async (type) => {
    await fc.assert(
      fc.property(anyShape(type), anyLook, fc.double({ min: 0.05, max: 8, noNaN: true }), fc.integer({ min: 0, max: 60 }), (made, style, scale, minStrokePx) => {
        const shape = { ...made, style: { ...made.style, ...style } };
        for (const mark of paintedBy(shape, { measure: halfWide, scale, minStrokePx })) {
          // A view that ends right where the mark does, on each of its four sides: it sees only the last bit of it.
          const { x, y, width, height } = reachOf(mark, scale);
          const sides: readonly Bounds[] = [
            { x: x - 1000, y, width: 1000, height },
            { x: x + width, y, width: 1000, height },
            { x, y: y - 1000, width, height: 1000 },
            { x, y: y + height, width, height: 1000 },
          ];
          for (const [i, clip] of sides.entries()) expect(isKept(shape, clip, scale, minStrokePx), `${mark.op}, side ${i}`).toBe(true);
        }
      }),
      { numRuns: 300 }
    );
  });

  // At a quarter of its size: a box 30 units (7.5 CSS pixels) wide whose right side is `gap` CSS pixels left of the view.
  const scale = 0.25;
  const beside = (gap: number, style: ShapeStyle): StandardShape => createRect({ x: -30 - gap / scale, y: 100, width: 30, height: 30, style });
  const plain: ShapeStyle = { fill: "#f00", stroke: "none" };

  it.each([
    ["a stroke of a fixed width on screen", { ...plain, stroke: "#000", strokeWidth: 320, screenSpaceStroke: true }, undefined],
    ["the thinnest stroke a view paints", { ...plain, stroke: "#000", strokeWidth: 1 }, 320],
    ["a shadow", { ...plain, shadow: { color: "#000", offsetX: 160 } }, undefined],
    ["the blur of a shadow", { ...plain, shadow: { color: "#000", blur: 160 } }, undefined],
    ["an outline of a fixed width on screen", { ...plain, screenSpaceStroke: true, outline: { stroke: "#0f0", offset: 80, strokeWidth: 80 } }, undefined],
    ["the glow of an outline", { ...plain, outline: { stroke: "#0f0", glow: { color: "#0f0", blur: 160 } } }, undefined],
  ] satisfies [string, ShapeStyle, number | undefined][])("still shows %s, 150 CSS pixels past the shape", (_, style, minStrokePx) => {
    expect(isKept(beside(150, style), windowAt(scale), scale, minStrokePx)).toBe(true);
    // without it the same shape is out of sight
    expect(isKept(beside(150, plain), windowAt(scale), scale, minStrokePx)).toBe(false);
  });

  it("is still left out where nothing of it can reach the view", () => {
    const style: ShapeStyle = { ...plain, stroke: "#000", strokeWidth: 4, screenSpaceStroke: true, shadow: { color: "#000", blur: 10, offsetX: 5 } };
    expect(isKept(beside(400, style), windowAt(scale), scale, 2)).toBe(false);
  });

  it("keeps a shape whose style has a number that is none, as one without bounds", () => {
    expect(isKept(beside(1000, { ...plain, shadow: { color: "#000", blur: NaN } }), windowAt(scale), scale)).toBe(true);
  });
});
