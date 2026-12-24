// @vitest-environment jsdom
/** A visible gap between two spans is a space (`measureGaps`): the cells of a table in a PDF, which has nothing between them. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bounds, PageView, TextLayerIndexOptions } from "../contracts";
import { bindTextLayer } from "../text-layer/bind";
import { extractTextInBounds } from "../text-layer/extract";
import { findTextInLayer, hasTextInLayer } from "../text-layer/search";
import { createTextLayerIndex, hasVisualTextGap } from "../text-layer/text-layer-index";
import { CHAR, element, installLayout, LINE, mountLayer, ORIGIN, row } from "./fixtures/text-layer/layout";

/** How often a layout was read, of an element or of text. */
let reads = 0;
const boxes = new WeakMap<Element, DOMRect>();

beforeAll(installLayout);
beforeEach(() => {
  reads = 0;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    reads++;
    return boxes.get(this) ?? new DOMRect();
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** A span as PDF.js makes them, with its box and that of each letter. */
function span(text: string, x: number, y = 0): HTMLElement {
  const made = element("span", row(text, x, y));
  boxes.set(made, new DOMRect(ORIGIN.x + x, ORIGIN.y + y, text.length * CHAR, LINE));
  return made;
}
const textOf = (layer: HTMLElement, options: TextLayerIndexOptions = { measureGaps: true }): string => createTextLayerIndex(layer, options).text;
/** "Amount" and "100", 34 apart. */
const table = (): HTMLElement => mountLayer(span("Amount", 0), span("100", 94));

describe("hasVisualTextGap", () => {
  const at = (x: number, y = 0, width = 40, height = 20): Bounds => ({ x, y, width, height });
  it.each([
    ["touch", at(0), at(40), false],
    ["overlap a little", at(0), at(37), false],
    ["are a tenth of the height apart", at(0), at(42), false],
    ["are more apart", at(0), at(42.1), true],
    ["touch, from right to left", at(40), at(0), false],
    ["are apart, from right to left", at(50), at(0), true],
    ["are half a line apart", at(0), at(40, 10), false],
    ["are on two lines", at(0), at(40, 11), true],
    ["are on two lines, one under the other", at(0), at(0, 20), true],
    ["are a word and its raised number", at(0), at(40, -2, 10, 12), false],
    ["are of no size, the first", at(0, 0, 0, 0), at(400), false],
    ["are of no size, the second", at(0), at(400, 0, 0, 0), false],
    ["have no height, and are apart", at(0, 0, 40, 0), at(80, 0, 40, 0), true],
  ])("two boxes that %s", (_, prev, next, expected) => {
    expect(hasVisualTextGap(prev, next)).toBe(expected);
    expect(hasVisualTextGap(new DOMRect(prev.x, prev.y, prev.width, prev.height), new DOMRect(next.x, next.y, next.width, next.height))).toBe(expected);
  });
});

describe("the index", () => {
  it("measures nothing by default, and joins the text as it is", () => {
    const layer = table();
    expect(textOf(layer, {})).toBe("Amount100");
    expect(textOf(layer, { measureGaps: false })).toBe("Amount100");
    expect(reads).toBe(0);
  });

  it("has a space for a gap, in either direction and between lines, and none in a word of two spans", () => {
    expect(textOf(table())).toBe("Amount 100");
    expect(textOf(mountLayer(span("100", 94), span("Amount", 0)))).toBe("100 Amount");
    expect(textOf(mountLayer(span("SOFT", 0), span("WARE", 40)))).toBe("SOFTWARE");
    expect(textOf(mountLayer(span("one", 0), span("two", 0, LINE)))).toBe("one two");
  });

  it("reads no layout where the answer is known", () => {
    expect(textOf(mountLayer(span("Amount ", 0), span("100", 94), span(" and", 200), span("soft\u00AD", 300), span("ware", 0, LINE)))).toBe("Amount 100 and soft\u00ADware");
    // only between "and" and "soft"
    expect(reads).toBe(2);
    reads = 0;
    expect(textOf(mountLayer(span("one", 0), element("br"), span("two", 0, LINE)))).toBe("one two");
    expect(reads).toBe(0);
  });

  it("measures each span once, however many follow each other", () => {
    expect(textOf(mountLayer(span("a", 0), span("b", 40), span("c", 50), span("d", 90)))).toBe("a bc d");
    expect(reads).toBe(4);
    // and anew after one whose end is known: only "c" and "d", and not "b" by the box of "a"
    reads = 0;
    expect(textOf(mountLayer(span("a", 0), span("b ", 10), span("c", 200), span("d", 210), span("e", 250)))).toBe("ab cd e");
    expect(reads).toBe(5);
    reads = 0;
    expect(textOf(mountLayer(span("a", 0), span("b", 10), element("br"), span("c", 0, LINE), span("d", 10, LINE)))).toBe("ab cd");
    expect(reads).toBe(4);
  });

  it("has none where nothing has a size: a layer that is not shown, or a page without a layout", () => {
    expect(textOf(mountLayer(element("span", "Amount"), element("span", "100")))).toBe("Amount100");
    const hidden = element("span", "100");
    expect(textOf(mountLayer(span("Amount", 0), hidden, span("200", 200)))).toBe("Amount100200");
  });

  it("does not judge text by the box of an element that holds more than it", () => {
    const outer = element("span", "un", element("b", "believ"), "able");
    boxes.set(outer, new DOMRect(0, 0, 300, 60));
    boxes.set(outer.querySelector("b")!, new DOMRect(200, 40, 60, 20));
    expect(textOf(mountLayer(outer))).toBe("unbelievable");
  });

  it("gives the boxes of any stretch, with the space in it, at its edge or alone", () => {
    const layer = mountLayer(span("Amount", 0), span("100", 94), span("EUR", 200));
    const { text, nodes, getRects } = createTextLayerIndex(layer, { measureGaps: true });
    expect(text).toBe("Amount 100 EUR");
    expect(nodes.map(({ start }) => start)).toEqual([0, 7, 11]);
    for (const { node, start } of nodes) expect(text.slice(start, start + node.length)).toBe(node.data);
    for (let start = 0; start <= text.length; start++) {
      for (let end = start; end <= text.length; end++) {
        const width = getRects(start, end).reduce((sum, rect) => sum + rect.width, 0);
        expect(width).toBe(text.slice(start, end).replace(/ /g, "").length * CHAR);
      }
    }
  });
});

describe("what is built on it", () => {
  it("finds a cell as a whole word, and a phrase over two cells", () => {
    const index = createTextLayerIndex(table(), { measureGaps: true });
    expect(findTextInLayer(index, "100", { matchMode: "word" })).toMatchObject([{ text: "100", start: 7, end: 10 }]);
    const [match] = findTextInLayer(index, "amount 100");
    expect(match!.rects.map(({ width }) => width)).toEqual([60, 30]);
    const joined = createTextLayerIndex(table());
    expect(hasTextInLayer(joined, "100", { matchMode: "word" })).toBe(false);
    expect(hasTextInLayer(joined, "amount 100")).toBe(false);
  });

  it("reads the same words out of a box, whether the index has the gaps or not", () => {
    const everything = { x: -5, y: -5, width: 900, height: 900 };
    const layers = [table(), mountLayer(span("SOFT", 0), span("WARE", 40), span("x", 82.1)), mountLayer(span("one", 0), span("two", 0, LINE))];
    for (const layer of layers) {
      const measured = createTextLayerIndex(layer, { measureGaps: true });
      for (const snap of ["char", "word"] as const) {
        expect(extractTextInBounds(createTextLayerIndex(layer), everything, { snap })).toBe(measured.text);
        expect(extractTextInBounds(measured, everything, { snap })).toBe(measured.text);
      }
    }
  });

  it("the text tools have them unless they are told not to", () => {
    const layer = table();
    const doc = { tools: [], getSnapshot: () => ({ tool: null, readOnly: false }), subscribe: () => () => undefined };
    const view = { doc, canvas: document.createElement("canvas"), pageId: "p", readOnly: false, transform: { scale: 1, offset: { x: 0, y: 0 } }, toClient: () => ORIGIN } as unknown as PageView;
    const indexed = (measureGaps?: boolean): string => {
      const controller = bindTextLayer(view, layer, { measureGaps });
      const { text } = controller.getIndex();
      controller.destroy();
      return text;
    };
    expect([indexed(), indexed(true), indexed(false)]).toEqual(["Amount 100", "Amount 100", "Amount100"]);
  });
});
