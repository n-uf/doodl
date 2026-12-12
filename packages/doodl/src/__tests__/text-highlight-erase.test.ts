// @vitest-environment jsdom
/**
 * A partly erased text highlight keeps whole words: every piece left after an
 * erase reads exactly the words it still covers (the word snap of the area
 * marks), pieces and their texts do not overlap, and a piece with no whole word
 * is removed.
 *
 * TODAY'S RULE. The council's ruling (n-uf/doodl#95, section 4, "package B")
 * replaces it for text highlights: the text follows the rects, char by char,
 * with no rounding to whole words (`text-highlight-erase-ruled.test.ts`; the
 * list is RULED.md). The tests below whose title ends in `[TODAY: retires at
 * stage 7]` disagree with the ruling and are removed, with the ruled
 * `test.fails` flipped to `test`, in the stage 7 change. The others agree with
 * both rules (the erase leaves whole words on each side, or removes all of the
 * mark) and stay. Whole words remain the rule for area marks.
 *
 * jsdom has no layout, so the text layer is two monospace lines
 * (CHAR_W px per character, LINE_H px per line) through a stubbed
 * Range.getBoundingClientRect.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { Doodl } from "../doodl";
import { registerBuiltinShapes } from "../shapes/register-builtins";
import type { TextHighlightShape } from "../shapes/text-highlight";
import type { Bounds } from "../types/geometry";
import { selectTextWith } from "./erase-by-selection";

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

let doodl: Doodl;

beforeEach(() => {
  registerBuiltinShapes();
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => undefined);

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
});

afterEach(() => {
  doodl.destroy();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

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

function highlight(rects: Bounds[], text = "original text"): void {
  doodl.addShape({
    id: "h1",
    type: "text-highlight",
    rects,
    text,
    style: { stroke: "#000", fill: "#ff0", strokeWidth: 1, opacity: 1 },
  } as unknown as TextHighlightShape);
}

/** Select the text under `rects` with the eraser, as a person does. */
function erase(rects: Bounds[]): void {
  selectTextWith(doodl, "text-unhighlight", rects);
}

function pieces(): TextHighlightShape[] {
  return doodl.getShapes().filter((s): s is TextHighlightShape => s.type === "text-highlight");
}

function texts(): string[] {
  return pieces().map((p) => p.text).sort();
}

function expectNoOverlap(): void {
  const all = pieces();
  const words = all.flatMap((p) => p.text.split(" "));
  expect(new Set(words).size).toBe(words.length);
  const rects = all.flatMap((p) => p.rects);
  for (const [i, a] of rects.entries()) {
    for (const b of rects.slice(i + 1)) {
      const sameLine = a.y === b.y;
      expect(sameLine && a.x < b.x + b.width && b.x < a.x + a.width).toBe(false);
    }
  }
}

describe("a partly erased text highlight keeps whole words", () => {
  test('erasing "mostly a" leaves the words on each side (was "mo" and "ostly a ma")', () => {
    highlight([over("is mostly a matter of")]);
    erase([over("mostly a")]);

    expect(texts()).toEqual(["is", "matter of"]);
    expectNoOverlap();
  });

  test("a mid-line erase keeps whole words on each side (was cut mid-word and overlapping) [TODAY: retires at stage 7]", () => {
    highlight([over("Reading is mostly a matter of finding the three or four")]);
    erase([over("a matter of finding the thr")]);

    // "ee" is 2 of the 5 characters of "three": under half, left out.
    expect(texts()).toEqual(["Reading is mostly", "or four"]);
    expectNoOverlap();
  });

  test("erasing a word in the middle leaves the words on each side intact", () => {
    highlight([over("is mostly a matter of")]);
    erase([over("a ")]);

    expect(texts()).toEqual(["is mostly", "matter of"]);
    expectNoOverlap();
  });

  test("a word cut by the erase is kept when half of it or more is left, else dropped [TODAY: retires at stage 7]", () => {
    highlight([over("is mostly a matter of")]);
    // erases "stly a ma": "mostly" keeps "mo" (2 of 6) and "matter" keeps "tter" (4 of 6)
    erase([chars(LINE_1.indexOf("mostly") + 2, LINE_1.indexOf("matter") + 2)]);

    expect(texts()).toEqual(["is", "matter of"]);
    expectNoOverlap();
  });

  test("an erase at the start trims the first words", () => {
    highlight([over("is mostly a matter")]);
    erase([over("is mostly ")]);

    expect(texts()).toEqual(["a matter"]);
    expect(pieces()[0]!.rects).toEqual([over("a matter")]);
  });

  test("an erase at the end trims the last words", () => {
    highlight([over("is mostly a matter")]);
    erase([over(" matter")]);

    expect(texts()).toEqual(["is mostly a"]);
  });

  test("an erase that cuts into the first word drops it when under half is left [TODAY: retires at stage 7]", () => {
    const m = LINE_1.indexOf("mostly");
    highlight([over("mostly a")]);
    erase([chars(m, m + 3)]);

    // "tly" is 3 of 6 characters: half is enough, the word stays whole.
    expect(texts()).toEqual(["mostly a"]);

    erase([chars(m + 3, m + 5)]);
    // "y" is 1 of 6 characters: dropped.
    expect(texts()).toEqual(["a"]);
  });

  test("a piece that no longer covers any whole word is removed [TODAY: retires at stage 7]", () => {
    highlight([over("mostly")]);
    erase([chars(LINE_1.indexOf("mostly"), LINE_1.indexOf("mostly") + 5)]);

    expect(pieces()).toEqual([]);
  });

  test("a split where neither side holds a whole word leaves nothing [TODAY: retires at stage 7]", () => {
    highlight([over("mostly")]);
    erase([chars(LINE_1.indexOf("mostly") + 2, LINE_1.indexOf("mostly") + 4)]);

    expect(pieces()).toEqual([]);
  });

  test("erasing across a line break trims both lines", () => {
    highlight([over("finding the three or four"), over("sentences that carry", 1)]);
    erase([over("three or four"), over("sentences that", 1)]);

    expect(texts()).toEqual(["carry", "finding the"]);
    expectNoOverlap();
  });

  test("erasing all of it removes the highlight", () => {
    highlight([over("is mostly a matter")]);
    erase([chars(0, LINE_1.length)]);

    expect(pieces()).toEqual([]);
  });

  test("an erase gesture is one undo step", () => {
    highlight([over("is mostly a matter of")]);
    doodl.clearHistory();
    erase([over("mostly a")]);

    expect(pieces()).toHaveLength(2);
    expect(doodl.undo()).toBe(true);
    expect(pieces()).toHaveLength(1);
    expect(doodl.canUndo()).toBe(false);
  });

  test("an untouched highlight keeps its text", () => {
    highlight([over("is mostly")]);
    erase([over("finding")]);

    expect(texts()).toEqual(["original text"]);
  });

  test("a word split over two spans of one piece is read once", () => {
    mount("Reading is abc", "def ghij klm");
    // One rect per span, as a selection across two spans gives.
    highlight([chars(0, 14), chars(14, 26)]);
    erase([chars(23, 26)]);

    expect(texts()).toEqual(["Reading is abcdef ghij"]);
  });

  test("a word split over two spans counts its letters in both rects [TODAY: retires at stage 7]", () => {
    mount("Reading is abc", "def ghij klm");
    highlight([chars(0, 14), chars(14, 26)]);
    // 3 letters of "abcdef" are in the first rect, 1 in the second: 4 of 6 is enough.
    erase([chars(15, 26)]);

    expect(texts()).toEqual(["Reading is abcdef"]);
  });
});

describe("a partly erased highlight on text without spaces (CJK)", () => {
  const SENTENCE = "这是一个很长的中文句子没有空格";

  beforeEach(() => mount(SENTENCE));

  test("erasing two characters in the middle leaves the characters on each side", () => {
    highlight([chars(0, SENTENCE.length)]);
    const at = SENTENCE.indexOf("中文");
    erase([chars(at, at + 2)]);

    expect(texts()).toEqual(["句子没有空格", "这是一个很长的"]);
    expectNoOverlap();
  });

  test("erasing the last three characters trims the text [TODAY: retires at stage 7]", () => {
    highlight([chars(0, SENTENCE.length)]);
    erase([chars(SENTENCE.length - 3, SENTENCE.length)]);

    // 没有 is one word with half of it left: kept whole. 空格 is gone.
    expect(texts()).toEqual(["这是一个很长的中文句子没有"]);
  });

  test("Thai: erasing one word leaves the words on each side", () => {
    const thai = "สวัสดีครับยินดีต้อนรับ ทุกคน";
    mount(thai);
    highlight([chars(0, thai.length)]);
    const at = thai.indexOf("ยินดี");
    erase([chars(at, at + 5)]);

    expect(texts()).toEqual(["ต้อนรับ ทุกคน", "สวัสดีครับ"]);
    expectNoOverlap();
  });

  // A word after punctuation is a word of its own, not a part of the one before.
  // TODAY: retires at stage 7 (the ruled rule keeps the punctuation with its piece). One case agrees with both
  // rules, "他说「你好」然后走了"; the stage 7 change keeps it when it removes this table.
  test.each([
    ["你好，世界。再见！朋友", "再见", ["你好，世界", "朋友"]],
    ["東京は、日本の首都です。", "日本", ["東京は", "の首都です"]],
    ["我们今天去公园，然后回家吃饭。", "公园", ["我们今天去", "然后回家吃饭"]],
    ["他说「你好」然后走了", "然后", ["他说「你好」", "走了"]],
    // The katakana middle dot separates the words of a list or a name.
    ["りんご・みかん・ぶどう", "みかん", ["りんご", "ぶどう"]],
    ["スティーブ・ジョブズが来た", "ジョブズ", ["スティーブ", "が来た"]],
    // An opening mark belongs to the word after it.
    ["彼は「ありがとう」と言った", "ありがとう", ["彼は", "と言った"]],
    ["iPhone（新型）を買う", "新型", ["iPhone", "を買う"]],
    // ASCII punctuation inside CJK text.
    ["我们今天去公园,然后回家吃饭", "公园", ["我们今天去", "然后回家吃饭"]],
  ])("%s: erasing %s leaves the words on each side", (sentence, word, expected) => {
    mount(sentence);
    highlight([chars(0, sentence.length)]);
    const at = sentence.indexOf(word);
    erase([chars(at, at + word.length)]);

    expect(texts()).toEqual([...expected].sort());
    expectNoOverlap();
  });

  test("a CJK word between Latin words keeps its spaces", () => {
    mount("read 中文 text");
    highlight([chars(0, 12)]);
    erase([chars(0, 5)]);

    expect(texts()).toEqual(["中文 text"]);
  });
});
