// @vitest-environment jsdom
/** The index of a text layer, and the text under a box or a shape. */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { BaseShape, Bounds, EllipseShape, FreehandShape, LineShape, RectShape, Schema, ShapeDef } from "../contracts";
import { createLine, createRect, createUnderline, freehandShape, lineShape, rectShape } from "../entries/shapes";
import { extractTextInBounds, extractTextInShape } from "../text-layer/extract";
import { createTextLayerIndex } from "../text-layer/text-layer-index";
import { CHAR, element, installLayout, LINE, measured, mountCaptured, mountLayer, pdfLines, place, row, type CapturedLine } from "./fixtures/text-layer/layout";
import jonathanWhitman from "./fixtures/text-layer/jonathan-whitman.json";
import registeredAddress from "./fixtures/text-layer/registered-address.json";
import softwareDevelopment from "./fixtures/text-layer/software-development.json";

beforeAll(installLayout);
beforeEach(() => {
  document.body.replaceChildren();
  measured.length = 0;
});

const WIDE: Bounds = { x: -5, y: -5, width: 1500, height: 1500 };
const chars = (from: number, to: number, line = 0): Bounds => ({ x: from * CHAR, y: line * LINE, width: (to - from) * CHAR, height: LINE });

describe("the index", () => {
  it("joins spans as they are, with a space where the markup ends a line or a block", () => {
    const layer = mountLayer(
      element("span", "SOFT"),
      element("span", "WARE"),
      element("br"),
      element("span", "development"),
      element("p", "of ", element("b", "one"), " kind"),
      element("p", "and an\u00AD"),
      element("p", "other"),
      element("style", "p { color: red }")
    );
    const { text, nodes } = createTextLayerIndex(layer);
    expect(text).toBe("SOFTWARE development of one kind and an\u00ADother");
    for (const { node, start } of nodes) expect(text.slice(start, start + node.length)).toBe(node.data);
  });

  it("measures nothing until it is asked for boxes, and then only what was asked", () => {
    const index = createTextLayerIndex(pdfLines(["first line", "second line"]));
    expect(measured).toEqual([]);
    index.getRects(6, 13);
    expect(measured.map(({ from, to }) => [from, to])).toEqual([
      [6, 10],
      [0, 2],
    ]);
  });

  it("gives boxes in page units, one for each line", () => {
    const layer = mountLayer(row("one\ntwo", 4, 8, 2));
    expect(createTextLayerIndex(layer, { scale: 2 }).getRects(1, 6)).toEqual([
      { x: 14, y: 8, width: 20, height: 20 },
      { x: 4, y: 28, width: 20, height: 20 },
    ]);
    // the page's corner is 10 to the right in the layer and 6 down
    expect(createTextLayerIndex(layer, { scale: 2, offset: { x: 10, y: 6 } }).getRects(0, 1)).toEqual([{ x: -1, y: 5, width: 10, height: 20 }]);
  });

  it("leaves out nodes the host does not want", () => {
    const layer = mountLayer(element("span", "keep"), element("i", "drop"), element("span", "this"));
    expect(createTextLayerIndex(layer, { filterNode: (node) => node.parentElement?.tagName !== "I" }).text).toBe("keep this");
  });
});

describe("skipEditable", () => {
  /** "Name " [textarea] " signed " [contenteditable] " end", all on one line. */
  function mountForm(): HTMLElement {
    const editable = element("div", element("b", row("typed by hand", 200)));
    editable.setAttribute("contenteditable", "");
    const island = element("span", row("island", 400));
    island.setAttribute("contenteditable", "false");
    editable.append(island);
    const select = element("select", element("option", row("chosen", 500)));
    const input = document.createElement("input");
    input.value = "secret";
    return mountLayer(element("span", row("Name", 0)), input, element("textarea", row("secret", 50)), element("span", row("signed", 120)), editable, select, element("span", row("end", 600)));
  }

  it("leaves out what a person types into, and everything inside it", () => {
    const layer = mountForm();
    expect(createTextLayerIndex(layer).text).toBe("Name secret signed typed by handisland chosen end");
    const index = createTextLayerIndex(layer, { skipEditable: true });
    expect(index.text).toBe("Name signed end");
    expect(extractTextInBounds(index, WIDE)).toBe("Name signed end");
    expect(extractTextInBounds(index, WIDE, { snap: "word" })).toBe("Name signed end");
    expect(extractTextInBounds(index, { x: 200, y: 0, width: 350, height: LINE })).toBe("");
    expect(extractTextInShape(index, RECT, rectDef)).toBe("Name signed end");
  });

  it("reads nothing in a layer that is itself inside an editable region", () => {
    const outside = element("div");
    outside.setAttribute("contenteditable", "true");
    const layer = mountLayer(element("span", row("typed")));
    outside.append(layer);
    document.body.append(outside);
    expect(createTextLayerIndex(layer, { skipEditable: true }).text).toBe("");
    expect(createTextLayerIndex(layer).text).toBe("typed");
  });

  it('text that says contenteditable="false" is ordinary text', () => {
    const fixed = element("span", row("fixed"));
    fixed.setAttribute("contenteditable", "false");
    expect(createTextLayerIndex(mountLayer(fixed), { skipEditable: true }).text).toBe("fixed");
  });

  it("goes together with filterNode", () => {
    const index = createTextLayerIndex(mountForm(), { skipEditable: true, filterNode: (node) => node.data !== "signed" });
    expect(index.text).toBe("Name end");
  });
});

describe("characters under a box", () => {
  it("takes each character whose centre is inside, line by line", () => {
    const index = createTextLayerIndex(pdfLines(["the first line", "the second one"]));
    expect(extractTextInBounds(index, { x: 4, y: 0, width: 52, height: LINE })).toBe("the fi");
    expect(extractTextInBounds(index, { x: 40, y: 0, width: 50, height: 2 * LINE })).toBe("first secon");
    expect(extractTextInBounds(index, { x: 300, y: 0, width: 50, height: 40 })).toBe("");
  });

  it("keeps the two halves of a character outside the basic plane together", () => {
    const index = createTextLayerIndex(mountLayer(row("a😀b")));
    expect(extractTextInBounds(index, WIDE)).toBe("a😀b");
  });

  it("a word of two spans that touch is one word, and a gap between two is a space", () => {
    const layer = mountLayer(element("span", row("SOFT")), element("span", row("WARE", 40)), element("span", row("LTD", 95)));
    const index = createTextLayerIndex(layer);
    expect(extractTextInBounds(index, WIDE)).toBe("SOFTWARE LTD");
  });

  it("a turned box holds what is inside it, not what is in the box around it", () => {
    const index = createTextLayerIndex(pdfLines(["aaaaaaaaaa", "bbbbbbbbbb", "cccccccccc"]));
    const box = { cx: 50, cy: 30, width: 60, height: 10, rotation: Math.PI / 2 };
    expect(extractTextInBounds(index, box)).toBe("aa bb cc");
    expect(extractTextInBounds(index, { ...box, rotation: 0 })).toBe("bbbbbb");
  });
});

describe("whole words under a box (v1's extract-word-snap)", () => {
  const captured = (fixture: CapturedLine) => {
    const index = createTextLayerIndex(mountCaptured(fixture));
    return {
      index,
      /** From the centre of the first character of `text` to the centre of its last. */
      over(text: string): Bounds {
        const from = index.text.indexOf(text);
        const [first] = index.getRects(from, from + 1);
        const [last] = index.getRects(from + text.length - 1, from + text.length);
        const x = first!.x + first!.width / 2;
        return { x, y: first!.y, width: last!.x + last!.width / 2 - x, height: first!.height };
      },
    };
  };
  const words = (text: string, box: Bounds = WIDE): string => {
    document.body.replaceChildren();
    return extractTextInBounds(createTextLayerIndex(mountLayer(...text.split("|").map((line, i) => row(line, 0, i * LINE)))), box, { snap: "word" });
  };

  it.each([
    ["registered-address", registeredAddress, "ered Address: 575 Lexington", "Address: 575 Lexington"],
    ["software-development", softwareDevelopment, "FTWARE DEVELOPMENT", "SOFTWARE DEVELOPMENT"],
    ["jonathan-whitman", jonathanWhitman, ": Jonathan R. Whitman,", "Jonathan R. Whitman"],
    ["jonathan-whitman", jonathanWhitman, "Jonathan R. Wh", "Jonathan R"],
  ])("%s: from the middle of a word in a captured PDF line", (_name, fixture, marked, expected) => {
    const { index, over } = captured(fixture);
    expect(extractTextInBounds(index, over(marked))).toBe(marked);
    expect(extractTextInBounds(index, over(marked), { snap: "word" })).toBe(expected);
  });

  it("a small mark inside a word is the word", () => {
    const { index, over } = captured(registeredAddress);
    const x = over("xi");
    expect(extractTextInBounds(index, { x: x.x - 1, y: x.y + 5, width: 2, height: 6 }, { snap: "word" })).toBe("Lexington");
  });

  it("takes a word from half its width on", () => {
    expect(words("abcdefghij klmnopqrst", { x: 50, y: 0, width: 100, height: 20 })).toBe("abcdefghij");
    expect(words("abcdefghij klmnopqrst", { x: 51, y: 0, width: 119, height: 20 })).toBe("klmnopqrst");
    expect(words("abcde fghij", { x: 47, y: 5, width: 16, height: 10 })).toBe("abcde fghij");
  });

  it("a thin mark between two lines takes the line it covers more, and a graze nothing", () => {
    expect(words("alpha beta|gamma delta", { x: 0, y: 8, width: 200, height: 13 })).toBe("alpha beta");
    expect(words("alpha beta|gamma delta", { x: 0, y: 11, width: 30, height: 20 })).toBe("gamma");
    expect(words("alpha beta", { x: 0, y: 18, width: 200, height: 60 })).toBe("");
    expect(words("abc def", { x: 31, y: 0, width: 8, height: 20 })).toBe("");
  });

  it("joins a word that is cut into spans, also when the mark is only on one of them", () => {
    const layer = mountLayer(element("span", row("Reg")), element("span", row("istered", 30)), element("span", row("Mail", 115)));
    const index = createTextLayerIndex(layer);
    expect(extractTextInBounds(index, chars(3, 10), { snap: "word" })).toBe("Registered");
    expect(extractTextInBounds(index, chars(0, 3), { snap: "word" })).toBe("Registered");
    expect(extractTextInBounds(index, WIDE, { snap: "word" })).toBe("Registered Mail");
  });

  it("drops stops, dashes and bullets at the ends, and keeps a sign or a leading dot", () => {
    for (const [text, expected] of [
      ["  Hello, world! ", "Hello, world"],
      ["...what?!", "what"],
      ["• Item one –", "Item one"],
      ["(see [1]).", "(see [1])"],
      ["$1,000.50;", "$1,000.50"],
      ["total: −1,250.00.", "total: −1,250.00"],
      [": −5", "−5"],
      [".NET", ".NET"],
      ["- list entry -", "list entry"],
      [":;,.!? - •", ""],
      ["、中文句子。", "中文句子"],
    ] as const) {
      expect(words(text), text).toBe(expected);
    }
  });

  it("cuts text without spaces into the words of the dictionary, and joins them without one", () => {
    expect(words("这是中文句子", chars(2, 6))).toBe("中文句子");
    expect(words("这是中文句子", { x: 31, y: 0, width: 29, height: 20 })).toBe("句子");
    expect(words("你好，世界。再见", chars(5, 8))).toBe("再见");
    expect(words("iPhoneの画面を")).toBe("iPhoneの画面を");
    expect(words("abc 中文 def")).toBe("abc 中文 def");
  });

  it("reads turned text word by word", () => {
    const text = "up the side";
    const node = place(
      document.createTextNode(text),
      text.split("").map((_char, i) => ({ x: 100, y: 300 - i * CHAR, width: LINE, height: CHAR }))
    );
    const index = createTextLayerIndex(mountLayer(node));
    expect(extractTextInBounds(index, { x: 95, y: 235, width: 30, height: 40 }, { snap: "word" })).toBe("the");
  });
});

const RECT: RectShape = { id: "r", type: "rect", style: { fill: "none" }, x: 0, y: -10, width: 1500, height: 60 };

/** Definitions with the parts extraction uses. A shape without a fill is hit on its line only, as on the canvas. */
const defWith = <TShape extends BaseShape>(type: TShape["type"], getOBB: ShapeDef<string, TShape>["getOBB"], isInside: (shape: TShape, x: number, y: number) => boolean) =>
  ({
    type,
    getOBB,
    hitTest: (shape: TShape, point: { x: number; y: number }) => ({ hit: !!shape.style.fill && shape.style.fill !== "none" && isInside(shape, point.x, point.y) }),
  }) as unknown as ShapeDef<TShape["type"], TShape>;

const rectDef = defWith<RectShape>(
  "rect",
  ({ x, y, width, height }) => ({ cx: x + width / 2, cy: y + height / 2, width, height, rotation: 0 }),
  (shape, x, y) => x >= shape.x && x <= shape.x + shape.width && y >= shape.y && y <= shape.y + shape.height
);
const ellipseDef = defWith<EllipseShape>(
  "ellipse",
  ({ cx, cy, rx, ry }) => ({ cx, cy, width: rx * 2, height: ry * 2, rotation: 0 }),
  ({ cx, cy, rx, ry }, x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1
);
const freehandDef = defWith<FreehandShape>(
  "freehand",
  ({ points }) => {
    const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
    const [left, top, right, bottom] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    return { cx: (left + right) / 2, cy: (top + bottom) / 2, width: right - left, height: bottom - top, rotation: 0 };
  },
  () => false
);

describe("the text under a shape", () => {
  it("goes by the outline, filled or not", () => {
    const index = createTextLayerIndex(pdfLines(["aaaaaaaaaa", "bbbbbbbbbb", "cccccccccc"]));
    const ellipse: EllipseShape = { id: "e", type: "ellipse", style: { fill: "none" }, cx: 50, cy: 30, rx: 50, ry: 25 };
    expect(extractTextInShape(index, ellipse, ellipseDef)).toBe("aaaaaa bbbbbbbbbb cccccc");
  });

  it("a pen stroke drawn round words holds them, also when it was left open", () => {
    const index = createTextLayerIndex(pdfLines(["sign here please"]));
    const loop: FreehandShape = {
      id: "f",
      type: "freehand",
      style: { fill: "none" },
      closed: false,
      points: [
        { x: 48, y: -4 },
        { x: 92, y: -4 },
        { x: 92, y: 24 },
        { x: 48, y: 24 },
      ],
    };
    expect(extractTextInShape(index, loop, freehandDef, { snap: "word" })).toBe("here");
    // a line through a word
    const stroke: FreehandShape = {
      ...loop,
      points: [
        { x: 52, y: 9 },
        { x: 88, y: 12 },
      ],
    };
    expect(extractTextInShape(index, stroke, freehandDef, { snap: "word" })).toBe("here");
  });

  describe("the built-in shapes", () => {
    const LINES = ["aaaaaaaaaa", "bbbbbbbbbb", "cccccccccc"];
    const style = { fill: "none", stroke: "#000", strokeWidth: 2 };
    const line = (from: readonly [number, number], to: readonly [number, number], more: Partial<LineShape> = {}): LineShape =>
      createLine({ start: { x: from[0], y: from[1] }, end: { x: to[0], y: to[1] }, style, ...more });

    it("a level line and an upright one take what they go through", () => {
      const index = createTextLayerIndex(pdfLines(LINES));
      const level = line([20, 30], [70, 30]);
      expect(lineShape.getOBB(level).height).toBe(0);
      expect(extractTextInShape(index, level, lineShape)).toBe("bbbbb");
      expect(extractTextInShape(index, line([20, 30], [70, 30], { endHead: "arrow" }), lineShape)).toBe("bbbbb");
      expect(extractTextInShape(index, level, lineShape, { snap: "word" })).toBe("bbbbbbbbbb");
      const upright = line([45, 0], [45, 60]);
      expect(lineShape.getOBB(upright).width).toBe(0);
      expect(extractTextInShape(index, upright, lineShape)).toBe("a b c");
      // one between the lines goes through none
      expect(extractTextInShape(index, line([20, 40], [70, 40]), lineShape)).toBe("");
      expect(extractTextInShape(index, line([200, 30], [270, 30]), lineShape)).toBe("");
    });

    it("a wide line takes what is under its stroke, beside its box", () => {
      const index = createTextLayerIndex(pdfLines(LINES));
      expect(extractTextInShape(index, line([25, 40], [65, 40], { style: { ...style, strokeWidth: 24 } }), lineShape)).toBe("bbbbb ccccc");
    });

    it("a level pen stroke, also one that has no width, means the words it goes through", () => {
      const index = createTextLayerIndex(pdfLines(["sign here please"]));
      const under = createUnderline({ x: 50, y: 0, width: 40, height: 10 }, style, { gap: 0 })!;
      expect(freehandShape.getOBB(under).height).toBe(0);
      expect(extractTextInShape(index, under, freehandShape)).toBe("here");
      const bare: FreehandShape = { ...under, style: { fill: "none", stroke: "none", strokeWidth: 0 } };
      expect(extractTextInShape(index, bare, freehandShape, { snap: "word" })).toBe("here");
      const none: FreehandShape = { ...bare, points: [], closed: true };
      expect(extractTextInShape(index, none, freehandShape)).toBe("");
    });

    it("a shadow does not make a small mark in a word mean another one", () => {
      const index = createTextLayerIndex(pdfLines(LINES));
      const mark = createRect({ x: 42, y: 25, width: 3, height: 10, style: { fill: "#ff0", shadow: { color: "#000", blur: 30, offsetY: 40 } } });
      expect(extractTextInShape(index, mark, rectShape, { snap: "word" })).toBe("bbbbbbbbbb");
    });
  });

  it("a shape with no points holds nothing, not the text at the page's corner", () => {
    const index = createTextLayerIndex(pdfLines(["hello brave world"]));
    const none: FreehandShape = { id: "f", type: "freehand", style: { fill: "none" }, closed: false, points: [] };
    expect(extractTextInShape(index, none, freehandShape, { snap: "word" })).toBe("");
  });

  it("takes a schema, and gives nothing for a shape it does not have", () => {
    const index = createTextLayerIndex(pdfLines(["hello brave world"]));
    const schema = { getDef: (type: string) => (type === "rect" ? rectDef : undefined) } as unknown as Schema<RectShape>;
    expect(extractTextInShape(index, { ...RECT, x: 60, width: 50 }, schema)).toBe("brave");
    expect(extractTextInShape(index, { ...RECT, type: "other" as "rect" }, schema)).toBe("");
  });
});
