/** Boxes of marked text: joining those of a line, and taking a part away. */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Bounds } from "../contracts";
import { mergeHighlightRects, subtractHighlightRects, subtractToPieces } from "../text-layer/markup-rects";

const box = (x: number, width: number, line = 0): Bounds => ({ x, y: line * 20, width, height: 20 });
const right = (rect: Bounds): number => rect.x + rect.width;
/** The whole numbers a list of boxes covers, by line. */
const covered = (rects: readonly Bounds[]): Set<string> => {
  const cells = new Set<string>();
  for (const { x, y, width } of rects) for (let i = x; i < x + width; i++) cells.add(`${y}:${i}`);
  return cells;
};

const anyRects = (maxLength: number) =>
  fc.array(
    fc.tuple(fc.nat(100), fc.integer({ min: 1, max: 40 }), fc.nat(3)).map(([x, width, line]) => box(x, width, line)),
    { maxLength }
  );

describe("mergeHighlightRects", () => {
  it("joins boxes of a line that overlap or touch, and leaves a real gap", () => {
    expect(mergeHighlightRects([box(50, 30), box(0, 30), box(31, 20)])).toEqual([box(0, 80)]);
    expect(mergeHighlightRects([box(0, 30), box(33, 20)])).toHaveLength(2);
  });

  it("keeps lines apart, from the top down, also when their boxes overlap a little", () => {
    const lines = [
      { x: 0, y: 34, width: 50, height: 20 },
      { x: 0, y: 17, width: 80, height: 20 },
      { x: 20, y: 0, width: 60, height: 20 },
    ];
    expect(mergeHighlightRects(lines)).toEqual([...lines].reverse());
  });

  it("takes a small box beside a large one into its line, and drops an empty one", () => {
    const raised = { x: 30, y: -3, width: 6, height: 10 };
    expect(mergeHighlightRects([box(0, 30), raised, box(80, 0)])).toEqual([{ x: 0, y: -3, width: 36, height: 23 }]);
  });

  it("covers the same, in order, with nothing left to join", async () => {
    await fc.assert(
      fc.property(anyRects(12), (rects) => {
        const merged = mergeHighlightRects(rects);
        // (a gap of up to a tenth of the line is closed)
        for (const cell of covered(rects)) expect(covered(merged).has(cell)).toBe(true);
        merged.forEach((rect, i) => {
          const next = merged[i + 1];
          if (next) expect(next.y > rect.y || (next.y === rect.y && next.x > right(rect) + 2)).toBe(true);
        });
        expect(mergeHighlightRects(merged)).toEqual(merged);
      })
    );
  });
});

describe("subtractHighlightRects", () => {
  it("trims an end, splits the middle, takes out the whole", () => {
    expect(subtractHighlightRects([box(0, 100)], [box(0, 30)])).toEqual([box(30, 70)]);
    expect(subtractHighlightRects([box(0, 100)], [box(70, 40)])).toEqual([box(0, 70)]);
    expect(subtractHighlightRects([box(0, 100)], [box(40, 20)])).toEqual([box(0, 40), box(60, 40)]);
    expect(subtractHighlightRects([box(0, 100)], [box(-5, 110)])).toEqual([]);
  });

  it("drops slivers of a cut, narrower than minWidth, and never a narrow box that was not cut", () => {
    const letter = box(200, 1.5);
    expect(subtractHighlightRects([box(0, 100), letter], [box(1.9, 96.2)])).toEqual([letter]);
    expect(subtractHighlightRects([box(0, 100)], [box(2, 96)])).toEqual([box(0, 2), box(98, 2)]);
    expect(subtractHighlightRects([box(0, 100)], [box(4, 92)], { minWidth: 5 })).toEqual([]);
  });

  it("a new piece begins where something was taken out, not at a line's end", () => {
    const lines = [box(0, 100, 0), box(0, 100, 1), box(0, 100, 2)];
    expect(subtractToPieces(lines, [box(40, 20, 1)])).toEqual([
      [lines[0], box(0, 40, 1)],
      [box(60, 40, 1), lines[2]],
    ]);
    expect(subtractToPieces(lines, [box(0, 100, 1)])).toEqual([[lines[0]], [lines[2]]]);
    expect(subtractToPieces(lines, [box(0, 40, 0)])).toEqual([[box(40, 60, 0), lines[1], lines[2]]]);
    // (a sliver is no piece, and still a place where something was taken out)
    expect(subtractToPieces(lines, [box(1, 99, 1)])).toEqual([[lines[0]], [lines[2]]]);
  });

  it("leaves what was not erased, less the slivers, and untouched boxes as the same objects", async () => {
    await fc.assert(
      fc.property(anyRects(8), anyRects(5), (some, erased) => {
        const rects = mergeHighlightRects(some);
        const left = subtractHighlightRects(rects, erased);
        const gone = covered(erased);
        for (const cell of covered(left)) expect(gone.has(cell)).toBe(false);
        for (const rect of left) expect(rects.includes(rect) || rect.width >= 2).toBe(true);
        const missing = [...covered(rects)].filter((cell) => !gone.has(cell) && !covered(left).has(cell));
        // what is missing is alone between two cuts, or between a cut and an end
        for (const cell of missing) {
          const [y, x] = cell.split(":").map(Number) as [number, number];
          for (const near of [x - 1, x + 1]) expect(missing.includes(`${y}:${near}`)).toBe(false);
        }
        for (const rect of rects) if (![...covered([rect])].some((cell) => gone.has(cell))) expect(left).toContain(rect);
      })
    );
  });
});
