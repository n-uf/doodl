// @vitest-environment jsdom
/**
 * `textPress`: a point over no letter resolves to the nearest place in the container's text,
 * whatever the browser answers there.
 *
 * jsdom has no layout: every text node is given its lines (10 px a character, 20 px high),
 * and the browser's caret lookup answers a letter where there is one. Where there is none it
 * answers as each case says: Chromium the text layer itself at offset 0 (on any PDF.js text
 * layer), others `.endOfContent`, an element around, or nothing.
 */

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { FakeMatrix, FakeQuad } from "../../__tests__/dom-geometry";
import { textPress } from "../nearest-text";

const W = 10;
const H = 20;

/** Where each line of a text node is: from this character on, at this left and top */
type LineAt = [from: number, left: number, top: number];
let layout: Map<Node, LineAt[]>;
/** Text across the page: the box around it (the finger is never over its letters here) */
let slanted: Map<Node, DOMRect>;
/** The page as it is turned on the screen; the layout is that of the page upright */
let turned: FakeMatrix;

interface Box {
  node: Text;
  from: number;
  length: number;
  left: number;
  top: number;
}
const boxes = (): Box[] =>
  [...layout].flatMap(([node, lines]) =>
    lines.map(([from, left, top], i) => ({
      node: node as Text,
      from,
      length: (lines[i + 1]?.[0] ?? (node as Text).length) - from,
      left,
      top,
    }))
  );

type Answer = { offsetNode: Node; offset: number } | null;
const doc = document as unknown as Record<string, unknown>;
/** What the browser says where there is no letter */
let miss: (x: number, y: number) => Answer;
let asked: unknown[][];

const letterAt = (clientX: number, clientY: number): Answer => {
  const { x, y } = turned.inverse().transformPoint({ x: clientX, y: clientY });
  const box = boxes().find(
    (b) => x >= b.left && x <= b.left + b.length * W && y >= b.top && y <= b.top + H
  );
  return box
    ? { offsetNode: box.node, offset: box.from + Math.round((x - box.left) / W) }
    : miss(x, y);
};

const originalGetClientRects = Range.prototype.getClientRects;
let rectsRead: number;
beforeEach(() => {
  layout = new Map();
  slanted = new Map();
  turned = new FakeMatrix();
  asked = [];
  rectsRead = 0;
  vi.stubGlobal("DOMMatrix", FakeMatrix);
  vi.stubGlobal("DOMQuad", FakeQuad);
  doc.caretPositionFromPoint = (...args: [number, number]) => {
    asked.push(args);
    return letterAt(...args);
  };
  Range.prototype.getClientRects = function (this: Range) {
    rectsRead++;
    const across = slanted.get(this.startContainer);
    if (across) return [across] as unknown as DOMRectList;
    return boxes()
      .filter((b) => b.node === this.startContainer)
      .map((b) => {
        const p = turned.transformPoint({ x: b.left, y: b.top });
        const q = turned.transformPoint({ x: b.left + b.length * W, y: b.top + H });
        return new FakeQuad(p, q).getBounds();
      }) as unknown as DOMRectList;
  };
});
afterEach(() => {
  vi.unstubAllGlobals();
  Range.prototype.getClientRects = originalGetClientRects;
  delete doc.caretPositionFromPoint;
  delete doc.caretRangeFromPoint;
  document.body.innerHTML = "";
});

/** A text layer of positioned spans, as PDF.js makes it (with its `.endOfContent`) */
function layer(spans: [text: string, left: number, top: number][], into: Node = document.body) {
  const container = document.createElement("div");
  container.className = "textLayer";
  for (const [text, left, top] of spans) {
    const span = document.createElement("span");
    span.textContent = text;
    container.append(span);
    layout.set(span.firstChild!, [[0, left, top]]);
  }
  const end = document.createElement("div");
  end.className = "endOfContent";
  container.append(end);
  into.appendChild(container);
  miss = () => ({ offsetNode: container, offset: 0 });
  return { container, end };
}

/** Where a press on this point begins, as [the text, the offset in it] */
const at = (container: Element, x: number, y: number): [string, number] | undefined => {
  const found = textPress(container)(x, y);
  return found && [(found[0] as Text).data, found[1]];
};

const MISSES: [string, (parts: { container: Element; end: Element }) => Answer][] = [
  ["the text layer at offset 0 (Chromium)", ({ container }) => ({ offsetNode: container, offset: 0 })],
  [".endOfContent (a PDF.js text layer)", ({ end }) => ({ offsetNode: end, offset: 0 })],
  ["an element around the container", () => ({ offsetNode: document.body, offset: 1 })],
  ["nothing", () => null],
];

describe("textPress, over no letter", () => {
  for (const [name, answer] of MISSES) {
    describe(`the browser answers ${name}`, () => {
      const page = (): Element => {
        const parts = layer([
          ["first line", 100, 100],
          ["second", 100, 140],
          ["the last line", 100, 200],
        ]);
        miss = () => answer(parts);
        return parts.container;
      };

      test("below the last line: the end", () => {
        const container = page();
        expect(at(container, 120, 230)).toEqual(["the last line", 13]);
        expect(at(container, 10, 900)).toEqual(["the last line", 13]);
      });

      test("above the first line: the start", () => {
        const container = page();
        expect(at(container, 180, 90)).toEqual(["first line", 0]);
        expect(at(container, 500, 0)).toEqual(["first line", 0]);
      });

      test("beside a line: its near end", () => {
        const container = page();
        expect(at(container, 90, 150)).toEqual(["second", 0]);
        // (the lines above and below reach further: the one the finger is level with counts)
        expect(at(container, 164, 150)).toEqual(["second", 6]);
        expect(at(container, 500, 150)).toEqual(["second", 6]);
        expect(at(container, 500, 210)).toEqual(["the last line", 13]);
      });

      test("between two lines: the letter above or below, on the nearer one", () => {
        const container = page();
        expect(at(container, 131, 170)).toEqual(["second", 3]);
        expect(at(container, 131, 190)).toEqual(["the last line", 3]);
      });
    });
  }

  test("a page shown small, its letters 1 px wide: beside a line all of it, its first and last letter too", () => {
    turned = new FakeMatrix("matrix(0.1, 0, 0, 0.1, 0, 0)");
    const { container } = layer([["the appendix.", 100, 100], ["a detail", 100, 140]]);
    // (the lines are at 10 to 23 px and 14 to 22 px across, 10 and 14 px down, 2 px high)
    expect(at(container, 24, 11)).toEqual(["the appendix.", 13]);
    expect(at(container, 40, 15)).toEqual(["a detail", 8]);
    expect(at(container, 9, 11)).toEqual(["the appendix.", 0]);
    expect(at(container, 2, 15)).toEqual(["a detail", 0]);
  });

  test("right-to-left text beside a line: its end on the left, its start on the right", () => {
    const { container } = layer([["first line", 100, 100], ["second", 100, 140]]);
    for (const span of container.querySelectorAll("span")) span.style.direction = "rtl";
    expect(at(container, 90, 110)).toEqual(["first line", 10]);
    expect(at(container, 300, 150)).toEqual(["second", 0]);
    // (the direction of the text, not of the page: an English line in it)
    container.querySelectorAll("span")[1]!.style.direction = "ltr";
    expect(at(container, 300, 150)).toEqual(["second", 6]);
  });

  test("ordinary text beside one of its lines: that line's end, asked of the browser", () => {
    document.body.innerHTML = `<div id="text"><p>one two three four</p></div>`;
    const container = document.getElementById("text")!;
    const node = container.querySelector("p")!.firstChild!;
    layout.set(node, [
      [0, 50, 100],
      [8, 50, 120],
    ]);
    miss = () => ({ offsetNode: container, offset: 0 });
    expect(at(container, 300, 110)).toEqual(["one two three four", 8]);
    expect(at(container, 300, 130)).toEqual(["one two three four", 18]);
    expect(at(container, 10, 130)).toEqual(["one two three four", 8]);
  });

  test("a line of a span for each word", () => {
    const { container } = layer([
      ["a long first line here", 100, 100],
      ["two", 100, 130],
      ["words", 140, 130],
    ]);
    expect(at(container, 400, 140)).toEqual(["words", 5]);
    expect(at(container, 135, 140)).toEqual(["two", 3]);
    // below it: the end of the line, whichever word is over the finger
    expect(at(container, 110, 160)).toEqual(["words", 5]);
    expect(at(container, 170, 160)).toEqual(["words", 5]);
    expect(at(container, 300, 160)).toEqual(["words", 5]);
  });

  test("a first line of a span for each word: above it the start of the line", () => {
    const { container } = layer([["two", 100, 100], ["words", 140, 100], ["then a long line", 100, 130]]);
    expect(at(container, 170, 80)).toEqual(["two", 0]);
    expect(at(container, 110, 80)).toEqual(["two", 0]);
  });

  test("two columns, their lines in pieces: the end of the line of that column", () => {
    const column = (name: string, left: number, rows: number) =>
      Array.from({ length: rows }, (_, i): [string, number, number][] => [
        [`${name}${i}a`, left, 100 + i * 30],
        [`${name}${i}b`, left + 60, 100 + i * 30],
      ]).flat();
    const { container } = layer([...column("l", 100, 3), ...column("r", 260, 3)]);
    expect(at(container, 110, 230)).toEqual(["l2b", 3]);
    expect(at(container, 170, 230)).toEqual(["l2b", 3]);
    expect(at(container, 265, 230)).toEqual(["r2b", 3]);
    expect(at(container, 170, 80)).toEqual(["l0a", 0]);
    expect(at(container, 325, 80)).toEqual(["r0a", 0]);
    // beside a line its near end still, in the gap between its pieces too
    expect(at(container, 200, 140)).toEqual(["l1b", 3]);
    expect(at(container, 255, 140)).toEqual(["r1a", 0]);
    expect(at(container, 132, 140)).toEqual(["l1a", 3]);
    // and under a shorter column
    const short = layer([...column("l", 100, 2), ...column("r", 260, 4)]).container;
    layout = new Map([...layout].filter(([node]) => short.contains(node)));
    expect(at(short, 110, 200)).toEqual(["l1b", 3]);
  });

  test("the last word of a line under a longer one: below the rest of that one, the last word", () => {
    const { container } = layer([["a long", 100, 100], ["line", 200, 100], ["end", 100, 130]]);
    expect(at(container, 230, 160)).toEqual(["end", 3]);
    expect(at(container, 300, 140)).toEqual(["end", 3]);
  });

  test("a large number is no piece of the heading level with its foot", () => {
    const number: [string, number, number] = ["01", 100, 100];
    const heading: [string, number, number] = ["The heading of a chapter", 100, 150];
    for (const spans of [[number, heading], [heading, number]]) {
      const { container } = layer(spans);
      const number = [...container.querySelectorAll("span")].find((s) => s.textContent === "01")!.firstChild!;
      layout.delete(number);
      slanted.set(number, new DOMRect(100, 20, 200, 145));
      miss = (x) => (x <= 300 ? { offsetNode: number, offset: 2 } : { offsetNode: container, offset: 0 });
      expect(at(container, 400, 60)).toEqual(["01", 2]);
      document.body.innerHTML = "";
      layout.clear();
    }
  });

  test("two columns: under one its end, never the text of the other", () => {
    const { container } = layer([
      ["left one", 100, 100],
      ["left two", 100, 130],
      ["right one", 300, 100],
      ["right two", 300, 130],
      ["right three", 300, 160],
      ["right four", 300, 190],
    ]);
    // level with a line of the right column, and under that column's end too
    expect(at(container, 110, 170)).toEqual(["left two", 8]);
    expect(at(container, 110, 220)).toEqual(["left two", 8]);
    expect(at(container, 310, 220)).toEqual(["right four", 10]);
    expect(at(container, 110, 90)).toEqual(["left one", 0]);
    expect(at(container, 310, 90)).toEqual(["right one", 0]);
    expect(at(container, 190, 140)).toEqual(["left two", 8]);
    expect(at(container, 290, 140)).toEqual(["right two", 0]);
  });

  // A page turned by its `/Rotate`: PDF.js turns the whole layer
  const turns: [number, string][] = [
    [90, "matrix(0, 1, -1, 0, 600, 0)"],
    [180, "matrix(-1, 0, 0, -1, 600, 800)"],
    [270, "matrix(0, -1, 1, 0, 0, 800)"],
  ];
  for (const [degrees, transform] of turns) {
    const page = (): Element => {
      turned = new FakeMatrix(transform);
      return layer([
        ["first line", 100, 100],
        ["second", 100, 140],
        ["the last line", 100, 200],
      ]).container;
    };
    /** `at` for a point of the upright page */
    const on = (container: Element, x: number, y: number): [string, number] | undefined => {
      const p = turned.transformPoint({ x, y });
      return at(container, p.x, p.y);
    };
    const same = (container: Element): void => {
      expect(on(container, 120, 230)).toEqual(["the last line", 13]);
      expect(on(container, 120, 500)).toEqual(["the last line", 13]);
      expect(on(container, 180, 90)).toEqual(["first line", 0]);
      expect(on(container, 400, 10)).toEqual(["first line", 0]);
      expect(on(container, 90, 150)).toEqual(["second", 0]);
      expect(on(container, 500, 150)).toEqual(["second", 6]);
      expect(on(container, 131, 170)).toEqual(["second", 3]);
      expect(on(container, 131, 190)).toEqual(["the last line", 3]);
    };

    test(`a page turned by ${degrees} degrees: as upright, along its own lines`, () => {
      const container = page();
      (container as HTMLElement).style.transform = transform;
      same(container);
    });

    test(`spans turned by ${degrees} degrees in a page that is not: the same`, () => {
      const container = page();
      for (const span of container.querySelectorAll("span")) span.style.transform = transform;
      same(container);
    });
  }

  test("a page turned by 90 degrees with its text turned back: an upright page", () => {
    const { container } = layer([["first line", 100, 100], ["last line", 100, 140]]);
    container.style.transform = "matrix(0, 1, -1, 0, 600, 0)";
    for (const span of container.querySelectorAll("span")) span.style.transform = "matrix(0, -1, 1, 0, 0, 0)";
    expect(at(container, 120, 300)).toEqual(["last line", 9]);
    expect(at(container, 120, 50)).toEqual(["first line", 0]);
  });

  for (const first of [true, false]) {
    test(`a watermark across the page, drawn ${first ? "before" : "after"} the text: no line of it`, () => {
      const { container } = layer([
        ...(first ? [["SAMPLE", 0, 0] as [string, number, number]] : []),
        ["first line", 100, 100],
        ["second", 100, 140],
        ["the last line", 100, 200],
        ...(first ? [] : [["SAMPLE", 0, 0] as [string, number, number]]),
      ]);
      const mark = [...container.querySelectorAll("span")].find((s) => s.textContent === "SAMPLE")!;
      mark.style.transform = "matrix(0.707, 0.707, -0.707, 0.707, 0, 0)";
      layout.delete(mark.firstChild!);
      slanted.set(mark.firstChild!, new DOMRect(80, 90, 400, 400));
      // in the box around it, level with a line and under the last one
      expect(at(container, 300, 150)).toEqual(["second", 6]);
      expect(at(container, 120, 300)).toEqual(["the last line", 13]);
      expect(at(container, 450, 450)).toEqual(["the last line", 13]);
      // out of it
      expect(at(container, 120, 600)).toEqual(["the last line", 13]);
      expect(at(container, 120, 50)).toEqual(["first line", 0]);
    });
  }

  test("a watermark on top of a line, where the browser is asked again: the line's nearer end", () => {
    const { container } = layer([["first line", 100, 100], ["second", 100, 140], ["SAMPLE", 0, 0]]);
    const mark = container.querySelectorAll("span")[2]!;
    mark.style.transform = "matrix(0.707, 0.707, -0.707, 0.707, 0, 0)";
    layout.delete(mark.firstChild!);
    slanted.set(mark.firstChild!, new DOMRect(80, 90, 400, 400));
    // its letters over the lines' middles from 160 px across on
    doc.caretPositionFromPoint = (x: number, y: number) =>
      x >= 160 && (y === 110 || y === 150) ? { offsetNode: mark.firstChild!, offset: 2 } : letterAt(x, y);
    expect(at(container, 190, 125)).toEqual(["first line", 10]);
    expect(at(container, 161, 133)).toEqual(["second", 6]);
    expect(at(container, 131, 125)).toEqual(["first line", 3]);
  });

  test("a scan a little askew has lines, and a heading is one however much higher it is", () => {
    const { container } = layer([["Heading", 100, 60], ["first line", 100, 140], [".", 290, 140]]);
    const [heading, line] = [...container.querySelectorAll("span")];
    line!.style.transform = "matrix(0.999, 0.035, -0.035, 0.999, 0, 0)";
    layout.delete(heading!.firstChild!);
    slanted.set(heading!.firstChild!, new DOMRect(100, 10, 300, 110));
    // (the full stop is the last piece of that line)
    expect(at(container, 120, 170)).toEqual([".", 1]);
    expect(at(container, 120, 5)).toEqual(["Heading", 0]);
  });

  test("a press that began in the text keeps its directions beside text that runs another way", () => {
    const { container } = layer([["first line", 100, 100], ["second", 100, 140], ["sideways", 0, 0]]);
    const side = container.querySelectorAll("span")[2]!;
    side.style.transform = "matrix(0, -1, 1, 0, 0, 0)";
    layout.delete(side.firstChild!);
    slanted.set(side.firstChild!, new DOMRect(40, 100, 20, 80));
    const press = textPress(container);
    press(131, 110);
    press(70, 145);
    expect(press(120, 300)?.slice(2)).toEqual([container.querySelectorAll("span")[1]!.firstChild, 6]);
  });

  test("the place does not depend on how far the text the press began in is stretched", () => {
    const { container } = layer([["first line", 100, 100], ["second", 240, 160], ["pressed", 600, 400]]);
    const [first, , pressed] = [...container.querySelectorAll("span")];
    for (const stretch of [0.25, 1, 3]) {
      pressed!.style.transform = `matrix(${stretch}, 0, 0, 1, 0, 0)`;
      const press = textPress(container);
      press(610, 410);
      // 22 px from the first line and 15 under it; 18 from the second and 25 over it
      expect(press(222, 135)?.slice(2)).toEqual([first!.firstChild, 10]);
    }
  });

  test("text that is not visible has no place", () => {
    const { container } = layer([["first line", 100, 100], ["hidden", 100, 140]]);
    container.querySelectorAll("span")[1]!.style.visibility = "hidden";
    expect(at(container, 120, 170)).toEqual(["first line", 10]);
  });

  test("a press reads the lines once, when a point is first over no letter", () => {
    const { container } = layer([["first line", 100, 100], ["second", 100, 140]]);
    const press = textPress(container);
    press(131, 110);
    expect(rectsRead).toBe(0);
    press(300, 110);
    expect(rectsRead).toBe(2);
    for (let y = 0; y < 300; y += 10) press(300, y);
    expect(rectsRead).toBe(2);
    textPress(container)(300, 110);
    expect(rectsRead).toBe(4);
  });

  test("the page scrolls during a press: the lines are read again, where they are now", () => {
    const { container } = layer([["first line", 100, 100], ["second", 100, 140]]);
    const [first, second] = [...container.querySelectorAll("span")].map((s) => s.firstChild!);
    let top = 0;
    container.getBoundingClientRect = () => new DOMRect(0, top, 600, 400);
    const press = textPress(container);
    press(131, 110);
    expect(press(300, 110)).toEqual([first, 3, first, 10]);
    top = -40;
    layout.set(first!, [[0, 100, 60]]).set(second!, [[0, 100, 100]]);
    expect(press(300, 110)).toEqual([first, 3, second, 6]);
    expect(rectsRead).toBe(4);
    press(300, 120);
    expect(rectsRead).toBe(4);
  });

  test("each point with where the press began, the first one in the text", () => {
    const { container } = layer([["first line", 100, 100], ["second", 100, 140]]);
    const [one, two] = [...container.querySelectorAll("span")].map((s) => s.firstChild);
    const press = textPress(container);
    layer([["page two", 100, 400]]);
    miss = () => ({ offsetNode: container, offset: 0 });
    expect(press(120, 410)).toBeUndefined();
    expect(press(131, 110)).toEqual([one, 3, one, 3]);
    expect(press(120, 300)).toEqual([one, 3, two, 6]);
    expect(press(120, 410)).toBeUndefined();
    expect(press(90, 150)).toEqual([one, 3, two, 0]);
  });

  test("ordinary text: the lines of a wrapped paragraph", () => {
    document.body.innerHTML = `<div id="text">\n<p>one two three four</p>\n<p></p>\n</div>`;
    const container = document.getElementById("text")!;
    const node = container.querySelector("p")!.firstChild!;
    layout.set(node, [
      [0, 50, 100],
      [8, 50, 120],
      [14, 50, 150],
    ]);
    miss = () => ({ offsetNode: container, offset: 3 });
    expect(at(container, 300, 145)).toEqual(["one two three four", 10 + 4]);
    expect(at(container, 40, 130)).toEqual(["one two three four", 8]);
    expect(at(container, 10, 160)).toEqual(["one two three four", 14]);
    expect(at(container, 60, 175)).toEqual(["one two three four", 18]);
    expect(at(container, 90, 99)).toEqual(["one two three four", 0]);
  });

  test("in a shadow root, which the browser is told each time", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const shadow = host.attachShadow({ mode: "open" });
    const { container } = layer([["first line", 100, 100], ["second line", 100, 130]], shadow);
    expect(at(container, 90, 110)).toEqual(["first line", 0]);
    expect(at(container, 150, 170)).toEqual(["second line", 11]);
    // (between the lines the browser is asked again, on the nearer one)
    expect(at(container, 131, 127)).toEqual(["second line", 3]);
    expect(asked).toHaveLength(4);
    for (const [, , options] of asked) expect(options).toEqual({ shadowRoots: [shadow] });
  });

  test("a container with no text, or a browser that never names a letter between lines: nothing", () => {
    const { container } = layer([]);
    expect(at(container, 10, 10)).toBeUndefined();
    const page = layer([["first line", 100, 100], ["second", 100, 140]]).container;
    doc.caretPositionFromPoint = () => ({ offsetNode: document.body, offset: 0 });
    expect(at(page, 131, 125)).toBeUndefined();
    // (beside a line, below and above the text, it is not asked: those ends are known)
    expect(at(page, 90, 110)).toEqual(["first line", 0]);
  });
});

describe("textPress, where the browser answers with a text", () => {
  test("that position, as it is, and no second question", () => {
    const { container } = layer([["first line", 100, 100]]);
    expect(at(container, 131, 110)).toEqual(["first line", 3]);
    // even where it is not the nearest
    const node = container.querySelector("span")!.firstChild!;
    miss = () => ({ offsetNode: node, offset: 7 });
    expect(at(container, 10, 900)).toEqual(["first line", 7]);
    expect(asked).toHaveLength(2);
  });

  test("another page's text: nothing", () => {
    const { container } = layer([["first line", 100, 100]]);
    layer([["page two", 100, 400]]);
    expect(at(container, 120, 410)).toBeUndefined();
  });

  test("the empty part of another page is over no letter: the end of this one", () => {
    const { container } = layer([["first line", 100, 100]]);
    layer([["page two", 100, 400]]);
    expect(at(container, 120, 380)).toEqual(["first line", 10]);
  });

  test("by caretRangeFromPoint where there is no caretPositionFromPoint", () => {
    const { container } = layer([["first line", 100, 100]]);
    delete doc.caretPositionFromPoint;
    doc.caretRangeFromPoint = (x: number, y: number) => {
      const found = letterAt(x, y)!;
      return { startContainer: found.offsetNode, startOffset: found.offset };
    };
    expect(at(container, 131, 110)).toEqual(["first line", 3]);
    expect(at(container, 90, 110)).toEqual(["first line", 0]);
  });
});
