/**
 * The text flow, in jsdom with a layout by hand (see `page.ts`): the characters that are measured for an area of the page, and
 * the quote that is made of the text under a note's box. The flow over real pages is in `__browser__`.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createTarget } from "../anchor";
import { buildFlow, rangeFromFlow, readFlowCharsInArea, segmentIndexAt } from "../text-flow";
import { openPage } from "./page";
import type { Page } from "./page";

let page: Page;
afterEach(() => page.close());

/** Two paragraphs, one above the other: each character is 10 px wide and 20 px high. */
const HTML = `<main data-box="100 100 400 200"><p id="a" data-box="100 100 300 20">One two</p><p id="b" data-box="100 140 300 20">Three  four</p></main>`;
const WHOLE = { x: 0, y: 0, width: 1000, height: 800 };

describe("readFlowCharsInArea", () => {
  const read = (area: typeof WHOLE, limit?: number) => {
    const flow = buildFlow(page.get("main"));
    const seen: string[] = [];
    readFlowCharsInArea(flow, { first: 0, last: flow.segments.length - 1 }, area, (at, end, _rect, isFirst) => seen.push(flow.text.slice(at, end) + (isFirst ? "!" : "")), limit);
    return seen.join("");
  };

  it("gives the characters of the text nodes that reach into the area, without the spaces, the first of each node marked", () => {
    page = openPage(HTML);
    expect(buildFlow(page.get("main")).text).toBe("One two Three four");
    expect(read(WHOLE)).toBe("O!netwoT!hreefour");
    expect(read({ x: 100, y: 135, width: 10, height: 10 })).toBe("T!hreefour");
    // (An edge that only touches is not in.)
    expect(read({ x: 0, y: 120, width: 1000, height: 20 })).toBe("");
  });

  it("measures no more than it is told to", () => {
    page = openPage(HTML);
    expect(read(WHOLE, 8)).toBe("O!netwoT!h");
    expect(read(WHOLE, 0)).toBe("");
  });

  it("tells where each character is in the window", () => {
    page = openPage(HTML);
    page.scrollTo(0, 50);
    const flow = buildFlow(page.get("#b"));
    const at: number[][] = [];
    readFlowCharsInArea(flow, { first: 0, last: 0 }, WHOLE, (_at, _end, rect) => at.push([rect.left, rect.top]));
    // ("four" is after two spaces in the markup.)
    expect(at.slice(4, 6)).toEqual([
      [140, 90],
      [170, 90],
    ]);
  });
});

describe("the quote of the text under a note's box", () => {
  const quote = (box: typeof WHOLE) => createTarget(box, { document: page.doc, element: page.get("main") }).selectors.find(({ type }) => type === "TextQuoteSelector");

  it("goes from the first character with its centre in the box to the last, in document px", () => {
    page = openPage(HTML);
    page.scrollTo(0, 50);
    expect(quote({ x: 138, y: 95, width: 34, height: 30 })).toMatchObject({ exact: "two", prefix: "One ", suffix: " Three four" });
    expect(quote({ x: 100, y: 95, width: 300, height: 70 })).toMatchObject({ exact: "One two Three four" });
    expect(quote({ x: 100, y: 300, width: 300, height: 70 })).toBeUndefined();
  });
});

describe("places in the flow", () => {
  it("finds the segment of an index, and none in the space between two blocks", () => {
    page = openPage(HTML);
    const flow = buildFlow(page.get("main"));
    expect([0, 6, 7, 8, 17, 18].map((at) => segmentIndexAt(flow, at))).toEqual([0, 0, -1, 1, 1, -1]);
    expect(rangeFromFlow(page.doc, flow, 4, 13)?.toString()).toBe("twoThree");
    expect(rangeFromFlow(page.doc, flow, 4, 8)).toBeNull();
    expect(rangeFromFlow(page.doc, flow, 4, 4)).toBeNull();
  });
});
