import { describe, expect, it } from "vitest";
import { DOCUMENTS_MIN, documentsHeight, placeForText, revealScroll, roomForText, SHAPES_MIN, SPLIT_GAP, splitSidebar, textHeight } from "./sidebar-split";

/*
 * Real heights of the sidebar (studio.css), 288px wide, shapes of one type:
 * Shapes heading 28.8, group heading 31.4, a row 38, group gap 4, the Expand / Collapse row 36.8; a PDF adds the
 * "on N pages" line, 22.1. What the two sections share is the window's height less the rest of the sidebar and the
 * 14px gap between them: window - 454.8, and window - 640.2 with the PDF page rail showing.
 */
const HEAD = 28.8 + 31.4;
const list = (rows: number, pdf = false) => HEAD + (pdf ? 22.1 : 0) + rows * 38 + 40.8;
const listMin = (rows: number, pdf = false) => HEAD + (pdf ? 22.1 : 0) + Math.min(rows, 3) * 38;
const room = (windowHeight: number, pdf = false) => windowHeight - (pdf ? 640.2 : 454.8);

function split(windowHeight: number, rows: number, lines: number, { pdf = false, expanded = false } = {}) {
  const s = splitSidebar({ room: room(windowHeight, pdf), list: list(rows, pdf), listMin: listMin(rows, pdf), text: Math.ceil(textHeight(lines)), expanded });
  return { list: Math.round(s.list), text: s.text };
}

describe("the Shapes list and the text share the sidebar", () => {
  it.each([
    // window, shapes, lines, PDF, list, text
    [900, 1, 40, false, 139, 306],
    [900, 10, 40, false, 267, 178],
    [900, 10, 9, false, 267, 178],
    [900, 30, 40, false, 267, 178],
    [1070, 1, 40, false, 139, 476],
    [1070, 10, 40, false, 380, 235],
    [1070, 10, 9, false, 397, 218],
    [1070, 30, 40, false, 380, 235],
    // 640: no room for three rows and three lines; the list takes it all and the floating line shows the text
    [640, 1, 40, false, 185, 0],
    [640, 10, 40, false, 185, 0],
    // with the page rail at 900 there is room for both only beside a single shape
    [900, 1, 40, true, 121, 139],
    [900, 10, 40, true, 260, 0],
    [900, 10, 9, true, 260, 0],
    [900, 30, 40, true, 260, 0],
    [1070, 1, 40, true, 162, 268],
    [1070, 10, 40, true, 257, 173],
    [1070, 10, 9, true, 257, 173],
    [1070, 30, 40, true, 257, 173],
    // the documents and the page rail fill a 640px sidebar: there is nothing to share
    [640, 10, 40, true, 0, 0],
  ])("window %i, %i shapes, %i lines, PDF %s: list %i, text %i", (windowHeight, rows, lines, pdf, wantList, wantText) => {
    expect(split(windowHeight, rows, lines, { pdf })).toEqual({ list: wantList, text: wantText });
  });

  it("says that there is no place for the text when it has no room at all, so the floating line shows it", () => {
    const at = (windowHeight: number, pdf: boolean) => placeForText({ open: true, head: 28.8, room: room(windowHeight, pdf), listMin: listMin(1, pdf) });
    expect(at(1070, true)).toBe(true);
    // a PDF's documents and page rail leave nothing at 640 px and lower
    expect(room(640, true)).toBeLessThan(0);
    for (const windowHeight of [640, 600, 500]) expect(at(windowHeight, true)).toBe(false);
  });

  it("says nothing while it is shut, or before it is laid out", () => {
    expect(placeForText({ open: false, head: 28.8, room: 500, listMin: 100 })).toBeNull();
    expect(placeForText({ open: true, head: 0, room: 0, listMin: 0 })).toBeNull();
  });

  it("shows both in full when they fit, however long the text", () => {
    const s = split(1070, 1, 20);
    expect(s.text).toBe(Math.ceil(textHeight(20)));
    expect(s.list).toBeGreaterThanOrEqual(Math.round(list(1)));
  });

  it("keeps the divider at one place for every long text, and gives room back to a short one", () => {
    expect(split(1070, 30, 40)).toEqual(split(1070, 30, 14));
    expect(split(1070, 30, 3).text).toBe(Math.ceil(textHeight(3)));
  });

  it("holds the text between 5 and 10 lines when the list is long", () => {
    const tall = splitSidebar({ room: 2000, list: 5000, listMin: 180, text: 3000 });
    expect(tall.text).toBe(Math.floor(textHeight(10)));
    const low = splitSidebar({ room: 320, list: 5000, listMin: 100, text: 3000 });
    expect(low.text).toBe(Math.floor(textHeight(5)));
  });

  it("in a short window keeps three rows and three lines, else gives the text up", () => {
    const enough = listMin(10) + textHeight(3);
    const at = (space: number, lines = 40) => splitSidebar({ room: space, list: list(10), listMin: listMin(10), text: textHeight(lines) });
    // the three rows win over the cap
    expect(at(300).list).toBeGreaterThanOrEqual(listMin(10));
    // just room for both minimums
    expect(at(enough).text).toBe(Math.floor(textHeight(3)));
    expect(at(enough - 1)).toEqual({ list: enough - 1, text: 0 });
    expect(at(-30)).toEqual({ list: 0, text: 0 });
    expect(roomForText(enough, listMin(10))).toBe(true);
    expect(roomForText(enough - 1, listMin(10))).toBe(false);
  });

  it("decides the place from the heights, the same for a short text and a long one", () => {
    for (const lines of [1, 3, 40])
      expect(splitSidebar({ room: 250, list: list(10), listMin: listMin(10), text: textHeight(lines) }).text).toBe(0);
  });

  it("has nothing to cut with no shapes or one line", () => {
    expect(splitSidebar({ room: 445, list: 190, listMin: 190, text: textHeight(1) })).toEqual({ list: 445 - 67, text: 67 });
    expect(splitSidebar({ room: 445, list: 0, listMin: 0, text: textHeight(1) })).toEqual({ list: 378, text: 67 });
  });

  it("lets the text take two thirds when asked, but never less than it had", () => {
    expect(split(900, 30, 40, { expanded: true })).toEqual({ list: 174, text: 271 });
    expect(split(900, 30, 40, { expanded: true }).list).toBeGreaterThanOrEqual(Math.floor(listMin(30)));
    // one shape leaves the text more than two thirds already
    expect(split(900, 1, 40, { expanded: true })).toEqual(split(900, 1, 40));
    // the whole of a text that is shorter than that
    expect(split(1070, 30, 12, { expanded: true }).text).toBe(Math.ceil(textHeight(12)));
  });
});

describe("the Documents list shares the sidebar with the sections below it", () => {
  /*
   * Five documents (200 px) are in the heights above, so what the list shares with the sections below is their room and
   * those 200 px (and the gap to the text, which the sections share).
   */
  const shared = (windowHeight: number, pdf = false) => room(windowHeight, pdf) + SPLIT_GAP + 200;
  const MANY = 200 + 20 * 34 + 30; // 20 drawings, all shown

  it("is as high as its rows while there is room", () => {
    expect(documentsHeight({ rows: 200, room: shared(900), text: true })).toBe(200);
    expect(documentsHeight({ rows: 302, room: shared(900), text: true })).toBe(302);
  });

  it.each([
    [1070, false],
    [900, false],
    [1070, true],
  ])("with 20 drawings the shapes keep three rows and the text three lines: window %i, PDF %s", (windowHeight, pdf) => {
    const all = shared(windowHeight, pdf);
    const documents = documentsHeight({ rows: MANY, room: all, text: true });
    expect(documents).toBeLessThan(MANY);
    expect(documents).toBeGreaterThan(DOCUMENTS_MIN);
    const s = splitSidebar({ room: all - documents - SPLIT_GAP, list: list(30, pdf), listMin: listMin(30, pdf), text: textHeight(40) });
    expect(s.list).toBeGreaterThanOrEqual(listMin(30, pdf));
    expect(s.text).toBeGreaterThanOrEqual(Math.floor(textHeight(3)));
  });

  it("takes more than it always had in an ordinary window, and never less in a low one", () => {
    const at = (windowHeight: number, pdf = false) => documentsHeight({ rows: MANY, room: shared(windowHeight, pdf), text: true });
    expect([at(1070), at(900), at(1070, true)]).toEqual([512, 342, 327]);
    for (const [windowHeight, pdf] of [[640, false], [500, false], [900, true], [640, true]] as const) expect(at(windowHeight, pdf)).toBe(DOCUMENTS_MIN);
    expect(documentsHeight({ rows: MANY, room: -40, text: true })).toBe(DOCUMENTS_MIN);
  });

  it("the drawer has no text to leave room for", () => {
    expect(documentsHeight({ rows: MANY, room: 600, text: false })).toBe(600 - SHAPES_MIN);
    expect(SHAPES_MIN).toBeGreaterThanOrEqual(listMin(3, true));
  });
});

describe("the selected row stays in view", () => {
  const base = { rowHeight: 38, viewport: 200, content: 600, fade: 14 };

  it("does not move a row that shows", () => {
    expect(revealScroll({ ...base, rowTop: 100, scrollTop: 40 })).toBe(40);
  });

  it("scrolls the least, clear of the soft edge", () => {
    expect(revealScroll({ ...base, rowTop: 300, scrollTop: 0 })).toBe(300 + 38 + 14 - 200);
    expect(revealScroll({ ...base, rowTop: 100, scrollTop: 300 })).toBe(100 - 14);
  });

  it("stops at the ends of the list, where there is no edge", () => {
    expect(revealScroll({ ...base, rowTop: 4, scrollTop: 90 })).toBe(0);
    expect(revealScroll({ ...base, rowTop: 560, scrollTop: 0 })).toBe(400);
  });

  it("shows the top of a row the list cannot hold", () => {
    expect(revealScroll({ ...base, viewport: 20, rowTop: 300, scrollTop: 0 })).toBe(300);
  });

  it("has nothing to scroll in a list that fits", () => {
    expect(revealScroll({ ...base, content: 150, rowTop: 100, scrollTop: 0 })).toBe(0);
  });
});
