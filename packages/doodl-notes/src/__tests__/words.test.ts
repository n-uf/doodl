/**
 * The words under a mark: above all the sign of the offset. Version 2 of the core wants the place of the page in the text
 * layer, version 1 wanted the opposite, and with the wrong one no words come and nothing says why.
 */
import { createRect } from "@n-uf/doodl/shapes";
import { createTextLayerIndex, extractTextInShape } from "@n-uf/doodl/text-layer";
import { afterEach, describe, expect, it } from "vitest";
import { schema } from "../marks";
import { wordsUnder } from "../words";
import { openPage } from "./page";
import type { Page } from "./page";

let page: Page;
afterEach(() => page.close());

/** Each character is 10 px wide and 20 px high. */
const TEXT = "Start free trial today";

function setup(html = `<section data-box="100 900 400 200"><p data-box="120 1000 300 20">${TEXT}</p></section>`) {
  page = openPage(html);
  const canvas = page.doc.createElement("canvas");
  canvas.dataset.box = "0 0 1000 800";
  page.doc.body.append(canvas);
  // (The overlay's canvas is fixed at the window's corner.)
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0 }) as DOMRect;
  return canvas;
}
/** A mark in viewport px over the characters `from` to `to` of the paragraph, as the page is scrolled now. */
const over = (from: number, to: number) => {
  const { left, top } = page.get("p").getBoundingClientRect();
  return createRect({ x: left + from * 10 - 2, y: top - 4, width: (to - from) * 10 + 4, height: 28, style: { fill: "none", stroke: "#000" } });
};

describe("wordsUnder", () => {
  it.each([0, 400, 950])("gives the words under the mark with the page scrolled by %i px", (y) => {
    const canvas = setup();
    page.scrollTo(0, y);
    expect(wordsUnder(page.doc, page.get("section"), [over(6, 16)], canvas)).toBe("free trial");
    expect(wordsUnder(page.doc, page.get("p"), [over(0, 5)], canvas)).toBe("Start");
  });

  it("the other sign of the offset gives nothing: the canvas's place in the layer is what counts", () => {
    setup();
    page.scrollTo(0, 400);
    const layer = page.get("section");
    const { left, top } = layer.getBoundingClientRect();
    const read = (offset: { x: number; y: number }): string => extractTextInShape(createTextLayerIndex(layer, { offset }), over(6, 16), schema);
    expect(read({ x: -left, y: -top })).toBe("free trial");
    expect(read({ x: left, y: top })).toBe("");
  });

  it("joins what is under several marks, each once", () => {
    const canvas = setup();
    expect(wordsUnder(page.doc, page.get("section"), [over(0, 5), over(11, 16), over(0, 5)], canvas)).toBe("Start trial");
  });

  it("reads nothing where a person types, and nothing from the whole page", () => {
    const canvas = setup(`<section data-box="100 900 400 200"><p data-box="120 1000 300 20">${TEXT}</p><input data-box="120 1040 100 20" value="secret"></section>`);
    expect(wordsUnder(page.doc, page.get("section"), [over(6, 16)], canvas)).toBeUndefined();
    expect(wordsUnder(page.doc, page.doc.body, [over(6, 16)], canvas)).toBeUndefined();
    page.get("p").setAttribute("contenteditable", "true");
    expect(wordsUnder(page.doc, page.get("p"), [over(6, 16)], canvas)).toBeUndefined();
  });
});
