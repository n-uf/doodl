/**
 * The words under a mark: that the marks (in the canvas's px) and the text (in the window's) are brought together however the
 * page is scrolled, what of the text is inside each kind of mark, and what is never read. What is read is held against the
 * core's own reader of the text under a shape, which a page may use for the same.
 */
import { createEllipse, createFreehand, createLine, createRect } from "@n-uf/doodl/shapes";
import { createTextLayerIndex, extractTextInShape } from "@n-uf/doodl/text-layer";
import { afterEach, describe, expect, it } from "vitest";
import { schema } from "../marks";
import type { Mark } from "../marks";
import { wordsUnder } from "../words";
import { openPage } from "./page";
import type { Page } from "./page";

let page: Page;
afterEach(() => page.close());

/** Each character is 10 px wide and 20 px high. */
const TEXT = "Start free trial today";

function setup(html = `<section data-box="100 900 400 200"><p data-box="120 1000 300 20">${TEXT}</p></section>`, at = { left: 0, top: 0 }) {
  page = openPage(html);
  const canvas = page.doc.createElement("canvas");
  canvas.dataset.box = "0 0 1000 800";
  page.doc.body.append(canvas);
  // (The overlay's canvas is fixed at the window's corner.)
  canvas.getBoundingClientRect = () => at as DOMRect;
  return canvas;
}
const style = { fill: "none", stroke: "#000", strokeWidth: 3 };
/** A mark in viewport px over the characters `from` to `to` of the paragraph, as the page is scrolled now. */
const over = (from: number, to: number) => {
  const { left, top } = page.get("p").getBoundingClientRect();
  return createRect({ x: left + from * 10 - 2, y: top - 4, width: (to - from) * 10 + 4, height: 28, style });
};

describe("wordsUnder", () => {
  it.each([0, 400, 950])("gives the words under the mark with the page scrolled by %i px", (y) => {
    const canvas = setup();
    page.scrollTo(0, y);
    expect(wordsUnder(page.doc, page.get("section"), [over(6, 16)], canvas)).toBe("free trial");
    expect(wordsUnder(page.doc, page.get("p"), [over(0, 5)], canvas)).toBe("Start");
  });

  it("counts from the canvas's corner, wherever that is", () => {
    const canvas = setup(undefined, { left: 30, top: 50 });
    page.scrollTo(0, 400);
    const mark = over(6, 16);
    expect(wordsUnder(page.doc, page.get("section"), [{ ...mark, x: mark.x - 30, y: mark.y - 50 }], canvas)).toBe("free trial");
    expect(wordsUnder(page.doc, page.get("section"), [{ ...mark, x: mark.x + 30, y: mark.y + 50 }], canvas)).toBeUndefined();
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
    page.get("p").removeAttribute("contenteditable");
    expect(wordsUnder(page.doc, page.get("p"), [over(6, 16)], canvas)).toBe("free trial");
    page.doc.designMode = "on";
    expect(wordsUnder(page.doc, page.get("p"), [over(6, 16)], canvas)).toBeUndefined();
  });

  it("looks in the block around an inline anchor, and not in the page when there is none", () => {
    const canvas = setup(`<div data-box="100 900 400 200"><b style="display:inline"><i style="display:contents">a</i></b><p data-box="120 1000 300 20">${TEXT}</p></div><span style="display:inline">x</span>`);
    expect(wordsUnder(page.doc, page.get("i"), [over(6, 16)], canvas)).toBe("free trial");
    expect(wordsUnder(page.doc, page.get("span"), [over(6, 16)], canvas)).toBeUndefined();
  });

  it("passes over scripts and styles", () => {
    const canvas = setup(`<section data-box="100 900 400 200"><p data-box="120 1000 300 20">Start<style data-box="120 1000 90 20">b{}</style><script data-box="120 1000 90 20">let x</script></p></section>`);
    expect(wordsUnder(page.doc, page.get("section"), [over(0, 9)], canvas)).toBe("Start");
  });
});

describe("where a word ends", () => {
  /** Boxes of text one after the other in one line, each at its own place. */
  const row = (...parts: [string, number, number?][]) =>
    setup(`<section data-box="0 0 900 200"><p data-box="0 0 900 200">${parts.map(([text, x, y = 100]) => `<span data-box="${x} ${y} ${text.length * 10} 20">${text}</span>`).join("")}</p></section>`);
  const all = () => createRect({ x: 0, y: 0, width: 900, height: 190, style });
  const read = (canvas: HTMLCanvasElement) => wordsUnder(page.doc, page.get("section"), [all()], canvas);

  it("text in two elements that touch is one word, and with a gap between them it is two", () => {
    expect(read(row(["SOFT", 100], ["WARE", 140]))).toBe("SOFTWARE");
    page.close();
    expect(read(row(["Home", 100], ["About", 160]))).toBe("Home About");
    page.close();
    // (The other way round on the screen.)
    expect(read(row(["Home", 160], ["About", 100]))).toBe("Home About");
  });

  it("text on the next line is another word, with no space in the markup", () => {
    expect(read(row(["Home", 100, 100], ["About", 100, 120]))).toBe("Home About");
  });

  it("a character outside the basic plane is whole, and one that is not shown is passed over", () => {
    const canvas = setup(`<section data-box="0 0 900 200"><p data-box="100 100 300 20">a😀b soft\u00adware</p></section>`);
    const rects = page.win.Range.prototype.getClientRects;
    // (jsdom's page gives every character a box: a browser gives the soft hyphen none.)
    page.win.Range.prototype.getClientRects = function (this: Range) {
      return (this.toString() === "\u00ad" ? [] : rects.call(this)) as unknown as DOMRectList;
    };
    const bounding = page.win.Range.prototype.getBoundingClientRect;
    page.win.Range.prototype.getBoundingClientRect = function (this: Range) {
      const rect = bounding.call(this);
      return this.toString() === "\u00ad" ? ({ ...rect, width: 0 } as DOMRect) : rect;
    };
    expect(read(canvas)).toBe("a😀b software");
  });
});

describe("the kinds of marks", () => {
  const at = (x: number, y: number) => ({ x: 120 + x, y: 100 + y });
  const marks: Record<string, Mark> = {
    "a box round the words": createRect({ x: 175, y: 90, width: 110, height: 40, style }),
    "a turned box": createRect({ x: 175, y: 90, width: 110, height: 40, rotation: Math.PI / 4, style }),
    "an oval": createEllipse({ cx: 230, cy: 110, rx: 52, ry: 14, style }),
    "a line through the words": createLine({ start: at(62, 10), end: at(158, 10), style }),
    "a line under the words": createLine({ start: at(62, 21), end: at(158, 21), style }),
    "an arrow to a word": createLine({ start: at(100, 80), end: at(80, 8), endHead: "arrow", style }),
    "a pen stroke round the words, left open": createFreehand({ points: [at(60, -20), at(160, -20), at(165, 40), at(55, 40), at(56, -5)], closed: false, style }),
    "the same, closed": createFreehand({ points: [at(60, -20), at(160, -20), at(165, 40), at(55, 40)], closed: true, style }),
    "an open bracket before the words": createFreehand({ points: [at(70, -5), at(58, -5), at(58, 25), at(70, 25)], closed: false, style }),
    "a pen stroke through the words": createFreehand({ points: [at(62, 10), at(100, 9), at(158, 11)], closed: false, style }),
    "a mark beside the text": createRect({ x: 600, y: 90, width: 110, height: 40, style }),
  };

  it.each(Object.entries(marks))("%s: as the core reads it", (_name, mark) => {
    const canvas = setup(`<section data-box="100 0 400 200"><p data-box="120 100 300 20">${TEXT}</p></section>`);
    const layer = page.get("section");
    const { left, top } = layer.getBoundingClientRect();
    const core = extractTextInShape(createTextLayerIndex(layer, { offset: { x: -left, y: -top }, skipEditable: true }), mark, schema);
    expect(wordsUnder(page.doc, layer, [mark], canvas) ?? "").toBe(core);
  });

  it("holds the text it is drawn round, filled or not, open or closed", () => {
    const canvas = setup(`<section data-box="100 0 400 200"><p data-box="120 100 300 20">${TEXT}</p></section>`);
    const read = (name: string) => wordsUnder(page.doc, page.get("section"), [marks[name]!], canvas);
    for (const name of ["a box round the words", "a line through the words", "a pen stroke round the words, left open", "the same, closed", "a pen stroke through the words"]) expect(read(name), name).toBe("free trial");
    for (const name of ["a line under the words", "a mark beside the text"]) expect(read(name), name).toBeUndefined();
  });

  it("holds the text inside a loop that is drawn twice round it", () => {
    const canvas = setup(`<section data-box="100 0 400 200"><p data-box="120 100 300 20">${TEXT}</p></section>`);
    const loop = [at(60, -20), at(160, -20), at(165, 40), at(55, 40)];
    expect(wordsUnder(page.doc, page.get("section"), [createFreehand({ points: [...loop, ...loop], closed: false, style })], canvas)).toBe("free trial");
  });
});
