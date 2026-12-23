import { describe, expect, it } from "vitest";
import { placeAt, scrollToPlace, type Span } from "./use-keep-place";

describe("the place kept over a turn", () => {
  const blocks: Span[] = [
    { top: -300, bottom: -200 },
    { top: 0, bottom: 0 }, // not drawn
    { top: -180, bottom: 20 },
    { top: 40, bottom: 90 },
  ];
  it("is the block at the line, and how far into it", () => {
    expect(placeAt(blocks, -20)).toEqual({ index: 2, part: 0.8, gap: 0 });
  });
  it("is the next block, when the line lies between two", () => {
    expect(placeAt(blocks, 30)).toEqual({ index: 3, part: 0, gap: 10 });
    expect(placeAt(blocks, 200)).toBeNull();
  });
  it("is found again after the text has wrapped anew, and brings back the old one after a turn back", () => {
    const place = placeAt(blocks, -20)!;
    const wrapped = { top: 500, bottom: 620 };
    const by = scrollToPlace(wrapped, place, 8);
    expect(placeAt([{ top: wrapped.top - by, bottom: wrapped.bottom - by }], 8)!.part).toBeCloseTo(place.part);
    expect(scrollToPlace(blocks[2]!, place, -20)).toBeCloseTo(0);
  });
});
