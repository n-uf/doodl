// @vitest-environment jsdom
/**
 * A partly erased text highlight, as the council ruled it (engine stage 0b; n-uf/doodl#95, section 4, "package B").
 *
 * `text-highlight-erase.test.ts` pins today's rule: whole words (the word snap of the area marks). The ruling
 * replaces it for text highlights: the text follows the rects.
 *   1. With a text layer, each surviving piece re-reads its text char by char from its own rects, in reading order.
 *      The erase splits the mark at every gap it opens. A word cut by the erase is not rounded to whole words.
 *   2. With no text layer, each piece keeps the old text and gets `textStale: true`.
 *   3. A piece whose re-read text is empty or only whitespace is removed.
 *   4. The first surviving piece in reading order keeps the mark's id; the others get new ids.
 *   5. If every piece is removed, the mark is removed.
 * Whole words stay the rule for AREA marks (rect, ellipse, polygon, freehand), where no char selection exists.
 *
 * The tests marked `test.fails` fail today on an assertion about the text of a piece: stage 7 (package B, on the
 * shared text map) turns each into a plain `test` in the same change, and the TODAY tests in
 * `text-highlight-erase.test.ts` that disagree retire there. The tests that already pass say where today's whole-word
 * result and the ruled char-level one coincide. A piece's text is trimmed at both ends and keeps its inner whitespace
 * (section 15 item 3), so texts are compared as they are. Only a mark whose rects changed is re-read; an untouched
 * highlight keeps its stored text, a host's included. See RULED.md.
 *
 * jsdom has no layout, so the text layer is monospace (CHAR_W px a character, LINE_H px a line) through a stubbed
 * Range.getBoundingClientRect, as in the old file.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { Doodl } from "../doodl";
import { registerBuiltinShapes } from "../shapes/register-builtins";
import type { TextHighlightShape } from "../shapes/text-highlight";
import type { Bounds } from "../types/geometry";
import { selectTextWith } from "./erase-by-selection";
import { mountView, type ViewRig } from "./page-view-harness";

const CHAR_W = 10;
const LINE_H = 20;
const LINE_1 = "Reading is mostly a matter of finding the three or four";
const LINE_2 = "sentences that carry the argument";

const rangeProto = Range.prototype as { getBoundingClientRect?: unknown };
let savedRangeRect: unknown;
const lineTops = new WeakMap<Text, number>();
const lineLefts = new WeakMap<Text, number>();

beforeAll(() => {
  savedRangeRect = rangeProto.getBoundingClientRect;
  (Range.prototype as unknown as { getBoundingClientRect: () => DOMRect }).getBoundingClientRect =
    function (this: Range): DOMRect {
      const node = this.startContainer as Text;
      const top = lineTops.get(node) ?? 0;
      const start = this.startContainer === this.endContainer ? this.startOffset : 0;
      const end = this.startContainer === this.endContainer ? this.endOffset : (node.textContent ?? "").length;
      return new DOMRect((lineLefts.get(node) ?? 0) + start * CHAR_W, top, (end - start) * CHAR_W, LINE_H);
    };
});

afterAll(() => {
  rangeProto.getBoundingClientRect = savedRangeRect;
});

function fakeContext(): CanvasRenderingContext2D {
  const fns = new Map<string, unknown>();
  return new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === "getTransform") return () => ({ a: 1, d: 1 });
        if (prop === "measureText") return () => ({ width: 0 });
        if (!fns.has(prop)) fns.set(prop, () => undefined);
        return fns.get(prop);
      },
      set: () => true,
    }
  ) as unknown as CanvasRenderingContext2D;
}

beforeEach(() => {
  registerBuiltinShapes();
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
});

afterEach(() => {
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

let doodl: Doodl;

/** A `Doodl` on a canvas with the two lines as its text layer. */
function setup(): void {
  const layer = document.createElement("div");
  layer.getBoundingClientRect = () => new DOMRect(0, 0, 800, 200);
  [LINE_1, LINE_2].forEach((line, i) => {
    const span = document.createElement("span");
    const text = document.createTextNode(line);
    lineTops.set(text, i * LINE_H);
    span.appendChild(text);
    layer.appendChild(span);
  });
  document.body.appendChild(layer);

  const canvas = document.createElement("canvas");
  canvas.width = 800;
  canvas.height = 200;
  canvas.getContext = (() => fakeContext()) as unknown as typeof canvas.getContext;
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, 800, 200);
  document.body.appendChild(canvas);
  doodl = new Doodl(canvas, { textLayer: layer });
}

/** Replace the text layer's text with one line of spans laid end to end. */
function mount(...spans: string[]): void {
  const layer = doodl.getTextLayer()!;
  layer.replaceChildren();
  let left = 0;
  for (const s of spans) {
    const span = document.createElement("span");
    const text = document.createTextNode(s);
    lineTops.set(text, 0);
    lineLefts.set(text, left * CHAR_W);
    left += s.length;
    span.appendChild(text);
    layer.appendChild(span);
  }
}

/** The rect of characters [from, to) of line 1 (or line 2). */
function chars(from: number, to: number, line = 0): Bounds {
  return { x: from * CHAR_W, y: line * LINE_H, width: (to - from) * CHAR_W, height: LINE_H };
}

/** The rect of the words of a line, found by their text. */
function over(text: string, line = 0): Bounds {
  const from = (line ? LINE_2 : LINE_1).indexOf(text);
  return chars(from, from + text.length, line);
}

/** The mark "h1" over `rects` */
function mark(rects: Bounds[], text = "original text"): TextHighlightShape {
  return {
    id: "h1",
    type: "text-highlight",
    rects,
    text,
    style: { stroke: "#000", fill: "#ff0", strokeWidth: 1, opacity: 1 },
  } as unknown as TextHighlightShape;
}

function highlight(rects: Bounds[], text?: string): void {
  doodl.addShape(mark(rects, text));
}

/** Select the text under `rects` with the eraser, as a person does. */
function erase(rects: Bounds[]): void {
  selectTextWith(doodl, "text-unhighlight", rects);
}

function pieces(): TextHighlightShape[] {
  return doodl.getShapes().filter((s): s is TextHighlightShape => s.type === "text-highlight");
}

/** The texts of the pieces as they are (the ruling trims a piece's text at both ends), sorted */
function texts(): string[] {
  return pieces().map((p) => p.text).sort();
}

// A crash of `erase()` must not count as the ruled failure of a `test.fails`: each describe has plain tests that erase
// the same way, and they go red with it.
describe("with a text layer: the text of a piece is the chars under its rects", () => {
  beforeEach(() => setup());
  afterEach(() => doodl.destroy());

  test.fails("a mid-line erase keeps the chars on each side, even the 2 of a cut word", () => {
    highlight([over("Reading is mostly a matter of finding the three or four")]);
    erase([over("a matter of finding the thr")]);
    // today: ["Reading is mostly", "or four"] ("ee" is under half of "three": dropped)
    expect(texts()).toEqual(["Reading is mostly", "ee or four"]);
  });

  test.fails("a word cut by the erase keeps the chars that are left, whatever their share of it", () => {
    highlight([over("is mostly a matter of")]);
    erase([chars(LINE_1.indexOf("mostly") + 2, LINE_1.indexOf("matter") + 2)]); // erases "stly a ma"
    // today: ["is", "matter of"]
    expect(texts()).toEqual(["is mo", "tter of"]);
  });

  test.fails("an erase that cuts into the first word leaves its remaining chars, and again", () => {
    const m = LINE_1.indexOf("mostly");
    highlight([over("mostly a")]);
    erase([chars(m, m + 3)]); // erases "mos"
    expect(texts()).toEqual(["tly a"]); // today: "mostly a" (half of the word was enough)
    erase([chars(m + 3, m + 5)]); // erases "tl"
    expect(texts()).toEqual(["y a"]); // today: ["a"]
  });

  test.fails("a piece with one char left is kept: the text is what is under its rect", () => {
    highlight([over("mostly")]);
    erase([chars(LINE_1.indexOf("mostly"), LINE_1.indexOf("mostly") + 5)]); // erases "mostl", leaves "y"
    expect(texts()).toEqual(["y"]); // today: removed (no whole word)
  });

  test.fails("an erase inside a word splits it into the chars on each side", () => {
    highlight([over("mostly")]);
    erase([chars(LINE_1.indexOf("mostly") + 2, LINE_1.indexOf("mostly") + 4)]); // erases "st"
    expect(texts()).toEqual(["ly", "mo"]); // today: nothing left
  });

  test.fails("a word split over two spans counts the chars of both rects: the letters left are read, not a whole word", () => {
    mount("Reading is abc", "def ghij klm");
    highlight([chars(0, 14), chars(14, 26)]);
    erase([chars(15, 26)]); // leaves "abc" in the first rect and "d" in the second
    expect(texts()).toEqual(["Reading is abcd"]); // today: "Reading is abcdef"
  });

  test.fails("the punctuation next to an erased word stays with its piece (CJK and kana, no spaces)", () => {
    const cases: Array<[string, string, string[]]> = [
      ["你好，世界。再见！朋友", "再见", ["你好，世界。", "！朋友"]],
      ["東京は、日本の首都です。", "日本", ["東京は、", "の首都です。"]],
      ["我们今天去公园，然后回家吃饭。", "公园", ["我们今天去", "，然后回家吃饭。"]],
      ["りんご・みかん・ぶどう", "みかん", ["りんご・", "・ぶどう"]],
      ["スティーブ・ジョブズが来た", "ジョブズ", ["スティーブ・", "が来た"]],
      ["彼は「ありがとう」と言った", "ありがとう", ["彼は「", "」と言った"]],
      ["iPhone（新型）を買う", "新型", ["iPhone（", "）を買う"]],
      ["我们今天去公园,然后回家吃饭", "公园", ["我们今天去", ",然后回家吃饭"]],
    ];
    // each case on its own highlight; the first that differs from today fails the test
    for (const [sentence, word, expected] of cases) {
      mount(sentence);
      for (const p of pieces()) doodl.removeShape(p.id);
      highlight([chars(0, sentence.length)]);
      const at = sentence.indexOf(word);
      erase([chars(at, at + word.length)]);
      expect(texts(), sentence).toEqual([...expected].sort());
    }
  });

  test.fails("the last chars of a CJK sentence erased: what is left is what is under the rect, not a rounded word", () => {
    const sentence = "这是一个很长的中文句子没有空格";
    mount(sentence);
    highlight([chars(0, sentence.length)]);
    erase([chars(sentence.length - 3, sentence.length)]); // erases "有空格"
    expect(texts()).toEqual(["这是一个很长的中文句子没"]); // today: "…没有" (half of the word 没有 was enough)
  });

  test("the first surviving piece, in reading order, keeps the mark's id; the others get new ids", () => {
    highlight([over("is mostly a matter of")]);
    erase([over("mostly a")]);
    const found = pieces();
    expect(found).toHaveLength(2);
    expect(found[0]!.text).toBe("is");
    expect(found[0]!.id).toBe("h1");
    expect(found[1]!.id).not.toBe("h1");
    expect(found[1]!.id).toMatch(/^shape-\d+-[a-z0-9]{6}$/);
  });

  test("a piece whose text is only whitespace is removed", () => {
    highlight([chars(LINE_1.indexOf("mostly"), LINE_1.indexOf("mostly") + 7)]); // "mostly "
    erase([over("mostly")]); // leaves the one space after it
    expect(pieces()).toEqual([]);
  });

  test("erasing all of it removes the highlight", () => {
    highlight([over("is mostly a matter")]);
    erase([chars(0, LINE_1.length)]);
    expect(pieces()).toEqual([]);
  });

  test("a mid-line erase that leaves whole words on each side agrees with today's rule (the old tests stay)", () => {
    highlight([over("is mostly a matter of")]);
    erase([over("mostly a")]);
    expect(texts()).toEqual(["is", "matter of"]);
    // an erase at the start and at the end trims the first and the last words
    for (const p of pieces()) doodl.removeShape(p.id);
    highlight([over("is mostly a matter")]);
    erase([over("is mostly ")]);
    expect(texts()).toEqual(["a matter"]);
  });

  test("an untouched highlight is never re-read: it keeps its stored text, a host's included", () => {
    highlight([over("is mostly")], "host's own text");
    erase([over("finding")]);
    expect(texts()).toEqual(["host's own text"]);
    expect((pieces()[0] as unknown as { textStale?: boolean }).textStale).toBeUndefined();
  });

  test("a stale text is not made when the layer can be read: no textStale on a re-read piece", () => {
    highlight([over("is mostly a matter of")]);
    erase([over("mostly a")]);
    for (const p of pieces()) expect((p as unknown as { textStale?: boolean }).textStale).toBeUndefined();
  });
});

// With no text layer there is no text to select, so `createDoodl` erases nothing: the rects reach the page view from
// its host (`applyTextSelection`).
describe("with no text layer: the pieces keep the old text and are marked stale", () => {
  let rig: ViewRig;

  beforeEach(() => {
    rig = mountView({ doc: { tool: "text-unhighlight" }, size: { width: 800, height: 200 } });
    rig.doc.setPageShapes("p", [mark([over("is mostly a matter of")])]);
    rig.view.applyTextSelection([over("mostly a")], "mostly a");
  });
  afterEach(() => rig.view.destroy());

  const found = (): TextHighlightShape[] => rig.doc.getPageShapes("p") as unknown as TextHighlightShape[];

  test("the erase splits the mark, each piece keeps the old text and the first one the id", () => {
    expect(found()).toHaveLength(2);
    for (const p of found()) expect(p.text).toBe("original text");
    expect(found()[0]!.id).toBe("h1");
  });

  test.fails("each piece keeps the old text and gets textStale: true", () => {
    expect(found()).toHaveLength(2);
    for (const p of found()) {
      expect(p.text).toBe("original text");
      expect((p as unknown as { textStale?: boolean }).textStale).toBe(true);
    }
    expect(found()[0]!.id).toBe("h1");
  });
});
