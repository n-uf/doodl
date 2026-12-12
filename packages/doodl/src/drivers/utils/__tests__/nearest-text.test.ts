// @vitest-environment jsdom
/**
 * `textPositionAt`: a point over no letter resolves to the nearest place in the container's
 * text, whatever the browser answers there.
 *
 * jsdom has no layout: every text node is given its lines (10 px a character, 20 px high),
 * and the browser's caret lookup answers a letter where there is one. Where there is none it
 * answers as each case says: Chromium up to 150 the text layer itself at offset 0, others
 * `.endOfContent`, an element around, or nothing.
 */

import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { textPositionAt } from "../nearest-text";

const W = 10;
const H = 20;

/** Where each line of a text node is: from this character on, at this left and top */
type LineAt = [from: number, left: number, top: number];
let layout: Map<Node, LineAt[]>;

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

const letterAt = (x: number, y: number): Answer => {
  const box = boxes().find(
    (b) => x >= b.left && x <= b.left + b.length * W && y >= b.top && y <= b.top + H
  );
  return box
    ? { offsetNode: box.node, offset: box.from + Math.round((x - box.left) / W) }
    : miss(x, y);
};

const originalGetClientRects = Range.prototype.getClientRects;
beforeEach(() => {
  layout = new Map();
  asked = [];
  doc.caretPositionFromPoint = (...args: [number, number]) => {
    asked.push(args);
    return letterAt(...args);
  };
  Range.prototype.getClientRects = function (this: Range) {
    return boxes()
      .filter((b) => b.node === this.startContainer || b.node.parentNode === this.startContainer)
      .map((b) => new DOMRect(b.left, b.top, b.length * W, H)) as unknown as DOMRectList;
  };
  globalThis.DOMRect ??= class {
    constructor(
      readonly left: number,
      readonly top: number,
      readonly width: number,
      readonly height: number
    ) {}
    get right(): number {
      return this.left + this.width;
    }
    get bottom(): number {
      return this.top + this.height;
    }
  } as unknown as typeof DOMRect;
});
afterEach(() => {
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

/** The position as [the text, the offset in it] */
const at = (container: Node, x: number, y: number): [string, number] | undefined => {
  const found = textPositionAt(container, x, y);
  return found && [(found[0] as Text).data, found[1]];
};

const MISSES: [string, (parts: { container: Element; end: Element }) => Answer][] = [
  ["the text layer at offset 0 (Chromium up to 150)", ({ container }) => ({ offsetNode: container, offset: 0 })],
  [".endOfContent (a PDF.js text layer)", ({ end }) => ({ offsetNode: end, offset: 0 })],
  ["an element around the container", () => ({ offsetNode: document.body, offset: 1 })],
  ["nothing", () => null],
];

describe("textPositionAt, over no letter", () => {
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

  test("a line of a span for each word", () => {
    const { container } = layer([
      ["a long first line here", 100, 100],
      ["two", 100, 130],
      ["words", 140, 130],
    ]);
    expect(at(container, 400, 140)).toEqual(["words", 5]);
    expect(at(container, 135, 140)).toEqual(["two", 3]);
    expect(at(container, 110, 160)).toEqual(["words", 5]);
  });

  test("under a column: its end, not the line level with the finger in the next column", () => {
    const { container } = layer([
      ["left one", 100, 100],
      ["left", 100, 130],
      ["two", 150, 130],
      ["right one", 300, 100],
      ["right two", 300, 130],
      ["right three", 300, 160],
      ["right four", 300, 190],
    ]);
    expect(at(container, 110, 170)).toEqual(["two", 3]);
    expect(at(container, 210, 140)).toEqual(["two", 3]);
    expect(at(container, 290, 140)).toEqual(["right two", 0]);
    expect(at(container, 110, 220)).toEqual(["right four", 10]);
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
    expect(asked).toHaveLength(3);
    for (const [, , options] of asked) expect(options).toEqual({ shadowRoots: [shadow] });
  });

  test("a container with no text, or a browser that never names a letter: nothing", () => {
    const { container } = layer([]);
    expect(at(container, 10, 10)).toBeUndefined();
    const page = layer([["first line", 100, 100]]).container;
    doc.caretPositionFromPoint = () => ({ offsetNode: document.body, offset: 0 });
    expect(at(page, 90, 110)).toBeUndefined();
  });
});

describe("textPositionAt, where the browser answers with a text", () => {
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
