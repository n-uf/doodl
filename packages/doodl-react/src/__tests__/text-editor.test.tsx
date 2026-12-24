/** The inline editor lays its text out as the canvas lays out a text shape. */
import { createText } from "@n-uf/doodl/shapes";
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { annotationSchema } from "../annotation-document";
import { TextEditor, type TextEditorProps } from "../components/text-editor";
import { editorIn, press, setUpPage, type } from "./harness";

const { host, render } = setUpPage();
const open = (props: Partial<TextEditorProps> = {}): HTMLElement => {
  render(<TextEditor position={{ x: 10, y: 20 }} style={{ fill: "#123456" }} fontSize={20} fontFamily="serif" scale={2} onCommit={() => {}} onCancel={() => {}} {...props} />);
  return editorIn(host())!;
};

describe("TextEditor", () => {
  it("grows with a line, and wraps words where the text does", () => {
    expect(open().style).toMatchObject({ whiteSpace: "pre", width: "max-content", left: "20px", top: "40px", fontSize: "40px", lineHeight: "1.25" });
    expect(open({ maxWidth: 150, lineHeight: 1.5 }).style).toMatchObject({ whiteSpace: "pre-wrap", overflowWrap: "anywhere", width: "300px", lineHeight: "1.5" });
  });

  it("wraps at the canvas's width, where the canvas leaves out the space a line is wrapped at", () => {
    // Arial's widths, in thousandths of the font size
    const widths: Record<string, number> = { W: 944, o: 556, r: 333, d: 556, s: 500, t: 278, h: 556, a: 556, w: 722, p: 556, e: 556, i: 222, f: 278, x: 500, " ": 278 };
    const measureWidth = (text: string, font: string): number => ([...text].reduce((sum, letter) => sum + widths[letter]!, 0) * parseFloat(/[\d.]+px/.exec(font)![0])) / 1000;
    const shape = createText({ id: "t", text: "Words that wrap at the width of the text", x: 200, y: 100, fontSize: 24, fontFamily: "Arial", maxWidth: 120 });
    const lines: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, { get: (known, name: string) => known[name] ?? (name === "fillText" ? (line: string) => lines.push(line) : name === "write" ? undefined : () => undefined) });
    annotationSchema.render(ctx as unknown as CanvasRenderingContext2D, [shape], { scale: 1, dpr: 1, measure: { measureWidth } });
    expect(lines).toEqual(["Words that", "wrap at the", "width of", "the text"]);
    const widest = Math.max(...lines.map((line) => measureWidth(line, "24px")));
    expect(widest).toBeCloseTo(118.7, 1);
    // The editor keeps that space, which hangs over the edge and is not seen: whoever measures its letters leaves it out.
    expect(widest + measureWidth(" ", "24px")).toBeGreaterThan(120);
    const editor = open({ initialText: shape.text, fontSize: 24, maxWidth: 120, scale: 1 });
    expect([editor.textContent, editor.style.width, editor.style.whiteSpace]).toEqual([shape.text, "120px", "pre-wrap"]);
  });

  it("puts the letters where the canvas does: half of the line's extra space is above them", () => {
    expect(open().style.transform).toBe("translate(0px, -5px)");
    expect(open({ textAlign: "center", textBaseline: "middle" }).style.transform).toBe("translate(-50%, -50%)");
    expect(open({ textAlign: "right", textBaseline: "bottom" }).style.transform).toBe("translate(calc(-100% + 0px), calc(-100% + 5px))");
    expect(open({ rotation: 0.5 }).style.transform).toBe("rotate(0.5rad) translate(0px, -5px)");
  });

  it("shows the box behind the text", () => {
    const { style } = open({ box: { fill: "#ffffaa", stroke: "#ff0000", strokeWidth: 2, cornerRadius: 4, padding: 6 } });
    expect(style).toMatchObject({ padding: "12px", borderRadius: "8px", transform: "translate(-12px, -17px)" });
    expect(style.background).not.toBe("transparent");
    expect(style.boxShadow).toContain("2px");
  });

  it("opens with the lines of a text, and commits them", () => {
    const onCommit = vi.fn();
    const editor = open({ initialText: "one\ntwo", onCommit });
    expect(editor.textContent).toBe("one\ntwo");
    expect(press("Enter", { shiftKey: true }, editor).defaultPrevented).toBe(false);
    type(editor, "one\ntwo\nthree\n");
    press("Enter", {}, editor);
    press("Enter", {}, editor);
    expect(onCommit.mock.calls).toEqual([["one\ntwo\nthree"]]);
  });

  it("cancels an empty text", () => {
    const onCancel = vi.fn();
    const editor = open({ onCancel });
    type(editor, "  \n ");
    press("Enter", {}, editor);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
