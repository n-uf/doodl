/** The inline editor lays its text out as the canvas lays out a text shape. */
import React from "react";
import { describe, expect, it, vi } from "vitest";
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
