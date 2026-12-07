import { describe, expect, it } from "vitest";
import { DEFAULT_TEXT_TOOL_STYLE } from "../../shapes/text/types";
import { addMarks, makeDoc, rect, record } from "./helpers";

describe("the document holds the text style for new text", () => {
  it("starts from the defaults, or from the textStyle option merged over them", () => {
    expect(makeDoc().doc.textStyle).toEqual(DEFAULT_TEXT_TOOL_STYLE);
    const { doc } = makeDoc({ textStyle: { fontSize: 30, fontWeight: "bold", color: "#f00" } });
    expect(doc.textStyle).toEqual({
      ...DEFAULT_TEXT_TOOL_STYLE,
      fontSize: 30,
      fontWeight: "bold",
      color: "#f00",
    });
  });

  it("the option ignores invalid values, as setTextStyle does", () => {
    const { doc } = makeDoc({ textStyle: { fontSize: -4, fontWeight: 5000, opacity: 7 } as never });
    expect(doc.textStyle.fontSize).toBe(DEFAULT_TEXT_TOOL_STYLE.fontSize);
    expect(doc.textStyle.fontWeight).toBe("normal");
    expect(doc.textStyle.opacity).toBe(1);
  });

  it("setTextStyle merges a partial over the current style", () => {
    const { doc } = makeDoc({ textStyle: { fontSize: 30 } });
    doc.setTextStyle({ fontFamily: "Georgia", textAlign: "center" });
    expect(doc.textStyle).toMatchObject({ fontSize: 30, fontFamily: "Georgia", textAlign: "center" });
  });

  it("invalid values are ignored, opacity is clamped, weights are 1 to 1000 or normal/bold", () => {
    const { doc } = makeDoc();
    doc.setTextStyle({ fontSize: 0, fontFamily: "  ", fontStyle: "oblique" as never, opacity: 2 });
    expect(doc.textStyle).toEqual({ ...DEFAULT_TEXT_TOOL_STYLE, opacity: 1 });
    doc.setTextStyle({ opacity: -1, fontWeight: 600 });
    expect(doc.textStyle).toMatchObject({ opacity: 0, fontWeight: 600 });
    doc.setTextStyle({ fontWeight: 0 as never });
    expect(doc.textStyle.fontWeight).toBe(600);
  });

  it("color: undefined goes back to following the drawing fill", () => {
    const { doc } = makeDoc({ textStyle: { color: "#0a0" } });
    doc.setTextStyle({ color: undefined });
    expect("color" in doc.textStyle).toBe(false);
  });

  it("textStyleChange fires with the new style, and only when the style changed", () => {
    const { doc } = makeDoc();
    const events = record(doc, ["textStyleChange"]);
    doc.setTextStyle({ fontSize: 22 });
    expect(events.count("textStyleChange")).toBe(1);
    expect(events.log[0]?.[1]).toBe(doc.textStyle);
    doc.setTextStyle({ fontSize: 22 });
    doc.setTextStyle({ fontSize: -1 });
    doc.setTextStyle({});
    expect(events.count("textStyleChange")).toBe(1);
  });

  it("the same object is returned until the style changes", () => {
    const { doc } = makeDoc();
    const a = doc.textStyle;
    expect(doc.textStyle).toBe(a);
    doc.setTextStyle({ fontSize: 22 });
    expect(doc.textStyle).not.toBe(a);
    expect(a.fontSize).toBe(DEFAULT_TEXT_TOOL_STYLE.fontSize);
  });

  it("changes no placed or selected mark, adds no history entry and fires no mark event", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")]]);
    doc.select(["a"]);
    const before = JSON.stringify(doc.getAllShapes());
    const entries = doc.undoCount;
    const events = record(doc, ["shapesChange", "change", "selectionChange", "historyChange"]);
    doc.setTextStyle({ fontSize: 40, color: "#123" });
    expect(JSON.stringify(doc.getAllShapes())).toBe(before);
    expect(doc.undoCount).toBe(entries);
    expect(events.log).toEqual([]);
  });

  it("is not part of the history: undo leaves it alone", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")]]);
    doc.setTextStyle({ fontSize: 40 });
    doc.undo();
    expect(doc.textStyle.fontSize).toBe(40);
  });
});
