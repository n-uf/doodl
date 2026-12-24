import { describe, expect, it, vi } from "vitest";
import type { TextMeasurer, TextShape } from "../contracts";
import { rotatePoint } from "../kernel/geometry";
import { createText, textShape } from "../shapes/text";
import { halfWide, paintedBy } from "../shapes/__tests__/harness";

/** Letters are 5 wide and 10 high. */
const text = (value: string, more: Partial<TextShape> = {}): TextShape => createText({ text: value, x: 100, y: 200, fontSize: 10, fontFamily: "Arial", ...more });
const linesOf = (shape: TextShape, measure: TextMeasurer | undefined = halfWide): (string | undefined)[] => paintedBy(shape, { measure }).filter(({ op }) => op === "fillText").map((painted) => painted.text);
const obb = (shape: TextShape) => textShape.getOBB(shape, halfWide);

describe("the lines of a text", () => {
  it("break at a line break, and between words at maxWidth", () => {
    expect(linesOf(text("one two\nthree"))).toEqual(["one two", "three"]);
    // 9 letters fit
    expect(linesOf(text("one two three four\nfive", { maxWidth: 45 }))).toEqual(["one two", "three", "four", "five"]);
    expect(linesOf(text("one two", { maxWidth: 35 }))).toEqual(["one two"]);
    expect(linesOf(text("a\n\nb", { maxWidth: 35 }))).toEqual(["a", "", "b"]);
  });

  it("break inside a word that is too long alone, and never inside a letter", () => {
    expect(linesOf(text("a extraordinary b", { maxWidth: 25 }))).toEqual(["a", "extra", "ordin", "ary b"]);
    expect(linesOf(text("😀😀😀", { maxWidth: 10 }))).toEqual(["😀😀", "😀"]);
    expect(linesOf(text("ab ", { maxWidth: 3 }))).toEqual(["a", "b"]);
  });

  it("are never squeezed: the canvas gets no width", () => {
    // (`fakeCanvas` throws for a fourth argument, and has no `scale`)
    for (const { state } of paintedBy(text("a long line of text", { maxWidth: 30 }), { measure: halfWide })) expect(state.font).toBe("normal normal 10px Arial");
  });

  it("are 1.25 letters apart, or lineHeight", () => {
    const heights = (shape: TextShape): number[] => paintedBy(shape, { measure: halfWide }).map(({ parts }) => parts[0]![0]!.y);
    // the first line's letters begin at y, and the canvas is told their middle
    expect(heights(text("a\nb\nc"))).toEqual([205, 217.5, 230]);
    expect(heights(text("a\nb", { lineHeight: 2 }))).toEqual([205, 225]);
    expect(obb(text("a\nb\nc")).height).toBe(37.5);
  });
});

describe("a text's box", () => {
  it("lies where alignment and baseline put it", () => {
    const boxOf = (more: Partial<TextShape>): number[] => {
      const { cx, cy, width, height } = obb(text("abcd", more));
      return [cx - width / 2, cy - height / 2, width, height];
    };
    // the line is 12.5 high, its letters 10
    expect(boxOf({})).toEqual([100, 198.75, 20, 12.5]);
    expect(boxOf({ textAlign: "center", textBaseline: "middle" })).toEqual([90, 193.75, 20, 12.5]);
    expect(boxOf({ textAlign: "right", textBaseline: "bottom" })).toEqual([80, 188.75, 20, 12.5]);
    expect(boxOf({ maxWidth: 60 })).toEqual([100, 198.75, 60, 12.5]);
    expect(boxOf({ box: { padding: 4 } })).toEqual([96, 194.75, 28, 20.5]);
  });

  it("turns about x and y", () => {
    const shape = text("abcd", { rotation: Math.PI / 2 });
    const { cx, cy, rotation } = obb(shape);
    const flat = obb(text("abcd"));
    const center = rotatePoint({ x: flat.cx, y: flat.cy }, { x: 100, y: 200 }, Math.PI / 2);
    expect([cx, cy, rotation]).toEqual([center.x, center.y, Math.PI / 2]);
    // the letters start 5 to the left of the anchor now: their middle, turned
    const { x, y } = paintedBy(shape, { measure: halfWide })[0]!.parts[0]![0]!;
    expect([x, y].map((value) => Number(value.toFixed(6)))).toEqual([95, 200]);
    const turned = textShape.applyTransform(shape, { kind: "rotate", origin: { x: 100, y: 200 }, deltaRad: 1 }, halfWide);
    expect([turned.x, turned.y]).toEqual([100, 200]);
  });

  it("is painted behind the letters, with its own stroke and round corners", () => {
    const shape = text("ab", { box: { fill: "#ff0", stroke: "#00f", strokeWidth: 3, cornerRadius: 4, padding: 5 } });
    const painted = paintedBy(shape, { measure: halfWide });
    expect(painted.map(({ op, state }) => [op, op === "stroke" ? state.strokeStyle : state.fillStyle])).toEqual([["fill", "#ff0"], ["stroke", "#00f"], ["fillText", "#000000"]]);
    expect(painted[1]!.state.lineWidth).toBe(3);
    expect(textShape.getAABB(shape, halfWide)).toEqual({ x: 93.5, y: 192.25, width: 23, height: 25.5 });
    expect(paintedBy({ ...shape, box: { padding: 5 } })).toHaveLength(1);
  });

  it("is hit as a whole, and nowhere else", () => {
    const shape = text("ab cd", { rotation: Math.PI / 2 });
    expect(textShape.hitTest(shape, { x: 95, y: 212 }, 0, halfWide)).toEqual({ hit: true, part: "fill" });
    expect(textShape.hitTest(shape, { x: 112, y: 205 }, 0, halfWide).hit).toBe(false);
  });
});

describe("a text that is resized", () => {
  const shape = text("one two three", { box: { padding: 5 } });
  const { cx, cy, width, height } = obb(shape);
  /** Its lower right corner is dragged. */
  const resize = (by: number, down: number, of = shape): TextShape =>
    textShape.applyTransform(of, { kind: "resizeOBB", box: { cx: cx + (width * (by - 1)) / 2, cy: cy + (height * (down - 1)) / 2, width: width * by, height: height * down, rotation: 0 }, flipX: false, flipY: false }, halfWide);
  const topLeft = (of: TextShape): number[] => {
    const box = obb(of);
    return [box.cx - box.width / 2, box.cy - box.height / 2].map((value) => Number(value.toFixed(6)));
  };

  it("wraps at the new width when only that changes", () => {
    const narrow = resize(0.6, 1);
    expect(narrow).toMatchObject({ fontSize: 10, maxWidth: 0.6 * width - 10 });
    expect(linesOf(narrow)).toEqual(["one two", "three"]);
    expect(obb(narrow).width).toBeCloseTo(0.6 * width);
    expect(topLeft(narrow)).toEqual(topLeft(shape));
  });

  it("has larger letters when both sides grow, and no width it wraps at", () => {
    const large = resize(2, 2);
    expect(large).toMatchObject({ fontSize: 20, box: { padding: 10 } });
    expect(large.maxWidth).toBeUndefined();
    expect(topLeft(large)).toEqual(topLeft(shape));
    expect(resize(3, 2).fontSize).toBe(20);
    expect(resize(1, 2).fontSize).toBe(10);
    expect(resize(0.5, 0.5).fontSize).toBe(5);
  });

  /** The top edge is dragged up by a part of the height (and its left one by a part of the width), as the box is turned. */
  const pullUp = (of: TextShape, up: number, left = 0): TextShape => {
    const box = obb(of);
    const middle = rotatePoint({ x: box.cx - (box.width * left) / 2, y: box.cy - (box.height * up) / 2 }, { x: box.cx, y: box.cy }, box.rotation);
    const target = { cx: middle.x, cy: middle.y, width: box.width * (1 + left), height: box.height * (1 + up), rotation: box.rotation };
    return textShape.applyTransform(of, { kind: "resizeOBB", box: target, flipX: false, flipY: false }, halfWide);
  };

  it.each([0, 0.7, Math.PI / 2])("stays where it is when only its top is dragged up, turned by %s", (rotation) => {
    const turned = { ...shape, rotation };
    for (const up of [0.1, 1, 5]) {
      const same = pullUp(turned, up);
      expect(same.fontSize).toBe(10);
      expect([same.x, same.y].map((value) => Number(value.toFixed(6)))).toEqual([shape.x, shape.y]);
      expect(obb(same)).toMatchObject({ width, height });
    }
    // with narrower lines it is higher, or its letters are larger: then its top goes to the new top
    const larger = pullUp(shape, 1, 1);
    expect(larger.fontSize).toBe(20);
    expect(topLeft(larger)).toEqual([cx - width / 2 - width, cy - height / 2 - height].map((value) => Number(value.toFixed(6))));
    expect(topLeft(pullUp(shape, -0.5))).toEqual([cx - width / 2, cy].map((value) => Number(value.toFixed(6))));
  });

  it("goes along where a group is scaled: its box moves as a whole", () => {
    const scaled = textShape.applyTransform(shape, { kind: "scale", origin: { x: cx, y: cy + height / 2 }, sx: 1, sy: 2 }, halfWide);
    expect(topLeft(scaled)).toEqual([cx - width / 2, cy - height * 1.5].map((value) => Number(value.toFixed(6))));
  });

  it("jumps nowhere on the way, and stays a text", () => {
    expect(resize(1.5, 1.0001).fontSize).toBeCloseTo(resize(1.5, 1).fontSize, 2);
    for (const [by, down] of [[0, 0], [0, 1], [1, 0]] as const) {
      const tiny = resize(by, down);
      expect(textShape.validate(tiny)).toBe(true);
      expect(tiny.fontSize).toBeGreaterThanOrEqual(1);
    }
  });
});

describe("measuring", () => {
  it("falls back to a table, the same everywhere", () => {
    const width = (value: string, more?: Partial<TextShape>): number => textShape.getOBB(text(value, { fontSize: 100, ...more })).width;
    expect(width("iiii")).toBeLessThan(width("nnnn"));
    expect(width("nnnn")).toBeLessThan(width("WWWW"));
    expect(width("漢字")).toBeCloseTo(200);
    expect(width("iW", { fontFamily: "monospace" })).toBeCloseTo(120);
    expect(width("nn", { fontWeight: "bold" })).toBeGreaterThan(width("nn"));
    expect(width("nn", { fontWeight: 700 })).toBeGreaterThan(width("nn"));
    // near Arial's own widths, as macOS measures them
    for (const [value, arial] of [["The quick brown fox jumps over the lazy dog", 1979], ["ACCOUNT NUMBER 12345", 1260], ["Hello, world (2024)", 839]] as const) {
      expect(Math.abs(width(value) / arial - 1), value).toBeLessThan(0.05);
    }
    expect(linesOf(text("one two three", { maxWidth: 40 }), undefined).length).toBeGreaterThan(1);
  });

  it("is done once for a text and a measurer", () => {
    const measureWidth = vi.fn(halfWide.measureWidth);
    const shape = text("one two", { maxWidth: 20 });
    const measure = { measureWidth };
    textShape.getOBB(shape, measure);
    const calls = measureWidth.mock.calls.length;
    expect(measureWidth.mock.calls[0]![1]).toBe("normal normal 10px Arial");
    textShape.getAABB(shape, measure);
    textShape.hitTest(shape, { x: 0, y: 0 }, 0, measure);
    expect(measureWidth).toHaveBeenCalledTimes(calls);
    expect(textShape.getOBB(shape).width).not.toBe(0);
    textShape.getOBB(shape, { measureWidth });
    expect(measureWidth.mock.calls.length).toBeGreaterThan(calls);
  });
});

describe("a text's letters", () => {
  it("have the style's fill, and its stroke where it has one", () => {
    expect(paintedBy(text("a"), {})[0]!.state).toMatchObject({ fillStyle: "#000000", textAlign: "left", textBaseline: "middle" });
    const painted = paintedBy(text("a", { fontWeight: 700, fontStyle: "italic", textAlign: "right", style: { fill: "#f00", stroke: "#00f", strokeWidth: 1 } }));
    expect(painted.map(({ op }) => op)).toEqual(["fillText", "strokeText"]);
    expect(painted[0]!.state).toMatchObject({ font: "italic 700 10px Arial", textAlign: "right" });
  });
});
