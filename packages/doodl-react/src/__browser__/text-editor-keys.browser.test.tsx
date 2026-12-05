/**
 * Home, End, PageUp and PageDown in the inline text editor move the caret and
 * never scroll the page (real Chromium; `<Doodl>` and `PageAnnotationLayer`
 * share the editor).
 *
 * The editor opens with its text selected. Chrome takes the first End after a
 * select-all as a scroll command, so the page behind it jumped to its end and
 * the caret stayed put. Each text here sits in a tall scrolling container.
 */

import { userEvent } from "@vitest/browser/context";
import {
  createTextShape,
  DEFAULT_TEXT_STYLE,
  registerBuiltinShapes,
  type DrawShape,
  type TextShape,
} from "@n-uf/doodl";
import React, { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Doodl } from "../doodl";
import { PageAnnotationLayer } from "../page-annotation-layer";

registerBuiltinShapes();

const WORDS = "alpha beta gamma";

const nextFrames = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  }
  await new Promise((resolve) => setTimeout(resolve, 30));
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  host.style.cssText = "position:absolute;left:0;top:0;width:600px;height:400px";
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  root.unmount();
  host.remove();
});

const canvas = (): HTMLCanvasElement => host.querySelector("canvas")!;
const editor = (): HTMLElement | null =>
  host.querySelector<HTMLElement>("[contenteditable]");
const scroller = (): HTMLElement => host.querySelector<HTMLElement>("[data-scroller]")!;

const placed = (): TextShape => ({
  ...createTextShape(WORDS, 40, 80, {
    fontSize: 20,
    fontFamily: "monospace",
    maxWidth: 400,
    style: { ...DEFAULT_TEXT_STYLE, fill: "#000000" },
  }),
  id: "words",
});

/** A scrolling container well taller than what it shows, the editor near its top */
function Scroller(props: { children: React.ReactNode }): React.ReactElement {
  return (
    <div
      data-scroller
      style={{ position: "relative", width: 500, height: 300, overflow: "auto" }}
    >
      <div style={{ position: "relative", width: 300, height: 200 }}>{props.children}</div>
      <div style={{ height: 6000 }} />
    </div>
  );
}

function PageHarness(props: { shape: TextShape }): React.ReactElement {
  const [shapes, setShapes] = useState<DrawShape[]>([props.shape]);
  return (
    <Scroller>
      <PageAnnotationLayer
        pageWidth={300}
        pageHeight={200}
        scale={1}
        tool="select"
        shapes={shapes}
        onShapesChange={setShapes}
      />
    </Scroller>
  );
}

const surfaces = {
  "<Doodl>": (shape: TextShape) =>
    root.render(
      <Scroller>
        <Doodl
          width={300}
          height={200}
          initialTool="select"
          boundsPolicy="allow"
          initialShapes={[shape]}
        />
      </Scroller>
    ),
  PageAnnotationLayer: (shape: TextShape) => root.render(<PageHarness shape={shape} />),
} as const;

/**
 * Opens the editor on the text with a double-click at `at` (its text is all
 * selected)
 */
async function openEditor(
  surface: keyof typeof surfaces,
  shape: TextShape = placed(),
  at: { x: number; y: number } = { x: 50, y: 90 }
): Promise<HTMLElement> {
  flushSync(() => surfaces[surface](shape));
  await nextFrames(4);
  const r = canvas().getBoundingClientRect();
  canvas().dispatchEvent(
    new MouseEvent("dblclick", { bubbles: true, clientX: r.left + at.x, clientY: r.top + at.y })
  );
  await nextFrames(3);
  const el = editor();
  expect(el).not.toBeNull();
  expect(document.activeElement).toBe(el);
  expect(el!.innerText).toBe(shape.text);
  return el!;
}

/** Characters between the start of the editor's text and a point of the selection */
function offsetOf(el: HTMLElement, node: Node, offset: number): number {
  const range = document.createRange();
  range.selectNodeContents(el);
  range.setEnd(node, offset);
  return range.toString().length;
}

/** The end of the selection that moves (its focus) */
function focusOffset(el: HTMLElement): number {
  const sel = window.getSelection()!;
  return offsetOf(el, sel.focusNode!, sel.focusOffset);
}

/** The end of the selection that stays (its anchor) */
function anchorOffset(el: HTMLElement): number {
  const sel = window.getSelection()!;
  return offsetOf(el, sel.anchorNode!, sel.anchorOffset);
}

/**
 * 22 monospace letters at 20 px run past the page, so the editor, which is as
 * wide as the room right of its left edge, wraps its text after "alpha beta "
 */
const wrapped = (): TextShape => ({
  ...createTextShape("alpha beta gamma delta", 160, 80, {
    fontSize: 20,
    fontFamily: "monospace",
    style: { ...DEFAULT_TEXT_STYLE, fill: "#000000" },
  }),
  id: "wrapped",
});

/** Three lines: "ab" 0-2, "cdef" 3-7, "gh" 8-10 */
const lines = (): TextShape => ({
  ...createTextShape("ab\ncdef\ngh", 40, 80, {
    fontSize: 20,
    fontFamily: "monospace",
    maxWidth: 400,
    style: { ...DEFAULT_TEXT_STYLE, fill: "#000000" },
  }),
  id: "lines",
});

const selected = (): string => window.getSelection()!.toString();

describe.each(Object.keys(surfaces) as (keyof typeof surfaces)[])("%s", (surface) => {
  it("End with the whole text selected: nothing scrolls, the caret is at the end", async () => {
    const el = await openEditor(surface);
    expect(selected()).toBe(WORDS);
    const before = scroller().scrollTop;
    await userEvent.keyboard("{End}");
    await nextFrames(2);
    expect(scroller().scrollTop).toBe(before);
    expect(window.getSelection()!.isCollapsed).toBe(true);
    expect(focusOffset(el)).toBe(WORDS.length);
  });

  it("Home: nothing scrolls, the caret is at the start", async () => {
    const el = await openEditor(surface);
    scroller().scrollTop = 40;
    const before = scroller().scrollTop;
    expect(before).toBe(40);
    await userEvent.keyboard("{Home}");
    await nextFrames(2);
    expect(scroller().scrollTop).toBe(before);
    expect(window.getSelection()!.isCollapsed).toBe(true);
    expect(focusOffset(el)).toBe(0);
  });

  it("PageDown and PageUp: nothing scrolls, the caret goes to the end and the start", async () => {
    const el = await openEditor(surface);
    scroller().scrollTop = 40;
    await userEvent.keyboard("{PageDown}");
    await nextFrames(2);
    expect(scroller().scrollTop).toBe(40);
    expect(window.getSelection()!.isCollapsed).toBe(true);
    expect(focusOffset(el)).toBe(WORDS.length);

    await userEvent.keyboard("{PageUp}");
    await nextFrames(2);
    expect(scroller().scrollTop).toBe(40);
    expect(window.getSelection()!.isCollapsed).toBe(true);
    expect(focusOffset(el)).toBe(0);
  });

  it("Ctrl+End and Ctrl+Home go to the end and the start of the text", async () => {
    const el = await openEditor(surface);
    await userEvent.keyboard("{Control>}{End}{/Control}");
    await nextFrames(2);
    expect(scroller().scrollTop).toBe(0);
    expect(window.getSelection()!.isCollapsed).toBe(true);
    expect(focusOffset(el)).toBe(WORDS.length);

    await userEvent.keyboard("{Control>}{Home}{/Control}");
    await nextFrames(2);
    expect(scroller().scrollTop).toBe(0);
    expect(window.getSelection()!.isCollapsed).toBe(true);
    expect(focusOffset(el)).toBe(0);
  });

  it("Shift+End and Shift+Home extend the selection", async () => {
    const el = await openEditor(surface);
    await userEvent.keyboard("{Home}");
    await nextFrames(2);
    expect(focusOffset(el)).toBe(0);

    await userEvent.keyboard("{Shift>}{End}{/Shift}");
    await nextFrames(2);
    expect(scroller().scrollTop).toBe(0);
    expect(selected()).toBe(WORDS);

    await userEvent.keyboard("{Home}{ArrowRight}{ArrowRight}");
    await userEvent.keyboard("{Shift>}{End}{/Shift}");
    await nextFrames(2);
    expect(selected()).toBe(WORDS.slice(2));

    await userEvent.keyboard("{Shift>}{PageUp}{/Shift}");
    await nextFrames(2);
    expect(scroller().scrollTop).toBe(0);
    expect(selected()).toBe(WORDS.slice(0, 2));
  });

  it("a soft-wrapped line: End stays at the end of the line it is on, Shift+Home selects back to its start", async () => {
    const el = await openEditor(surface, wrapped(), { x: 170, y: 90 });
    // the text wraps in the editor: its second line is shorter than the box
    expect(el.getBoundingClientRect().height).toBeGreaterThan(40);
    await userEvent.keyboard("{Control>}{Home}{/Control}");
    await userEvent.keyboard("{End}");
    expect(window.getSelection()!.isCollapsed).toBe(true);
    expect(focusOffset(el)).toBe(11);
    await userEvent.keyboard("{End}");
    expect(focusOffset(el)).toBe(11);
    await userEvent.keyboard("{Shift>}{Home}{/Shift}");
    expect(selected()).toBe("alpha beta ");
    expect(anchorOffset(el)).toBe(11);
    expect(focusOffset(el)).toBe(0);
  });

  it("the anchor after the focus: Shift+Home then Shift+End turn the selection around the anchor", async () => {
    const el = await openEditor(surface, lines(), { x: 50, y: 90 });
    // everything selected (0 to 10): Shift+Home moves the focus to the start of the last line
    await userEvent.keyboard("{Shift>}{Home}{/Shift}");
    expect(anchorOffset(el)).toBe(0);
    expect(focusOffset(el)).toBe(8);

    // a caret in the middle of the second line, after "cd"
    await userEvent.keyboard("{Control>}{Home}{/Control}{ArrowDown}{ArrowRight}{ArrowRight}");
    expect(window.getSelection()!.isCollapsed).toBe(true);
    expect(focusOffset(el)).toBe(5);
    await userEvent.keyboard("{Shift>}{Home}{/Shift}");
    expect(anchorOffset(el)).toBe(5);
    expect(focusOffset(el)).toBe(3);
    expect(selected()).toBe("cd");
    await userEvent.keyboard("{Shift>}{End}{/Shift}");
    expect(anchorOffset(el)).toBe(5);
    expect(focusOffset(el)).toBe(7);
    expect(selected()).toBe("ef");
  });

  it("typing, arrows and Enter are unchanged: Enter commits the edited text", async () => {
    const el = await openEditor(surface);
    await userEvent.keyboard("{End}");
    await userEvent.keyboard(" delta");
    expect(el.innerText).toBe(`${WORDS} delta`);
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}x");
    expect(el.innerText).toBe(`${WORDS} delxta`);
    await userEvent.keyboard("{Enter}");
    await nextFrames(3);
    expect(editor()).toBeNull();
  });
});
