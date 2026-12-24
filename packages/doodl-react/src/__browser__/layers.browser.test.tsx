/**
 * What only a browser can show of `<DoodlCanvas>` and `PageAnnotationLayer` (real Chromium, real mouse and keys):
 *
 * - the canvas has its page's box, and a mark is painted where it was drawn, also at a zoom;
 * - the letters stay where they are when the text editor commits: one line, several, wrapped, centred, turned;
 * - a real drag over DOM text makes a markup with the text and the boxes of the words;
 * - highlights are crisp by default.
 */

import { userEvent } from "vitest/browser";
import type { DoodlDocument } from "@n-uf/doodl";
import { createText, createTextMarkup, type TextShape } from "@n-uf/doodl/shapes";
import React, { createRef } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAnnotationDocument, type AnnotationShape } from "../annotation-document";
import { DoodlCanvas, type DoodlCanvasRef } from "../doodl-canvas";
import { PageAnnotationLayer } from "../page-annotation-layer";

type Doc = DoodlDocument<AnnotationShape>;
type Positioned = Parameters<typeof userEvent.dragAndDrop>[2] & Record<"sourcePosition" | "targetPosition", { x: number; y: number }>;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  host.style.cssText = "position: relative; width: 600px; height: 400px; background: #fff";
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  root.unmount();
  host.remove();
});

const render = (ui: React.ReactNode): void => flushSync(() => root.render(ui));
const settle = async (frames = 3): Promise<void> => {
  for (let i = 0; i < frames; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
};
const canvas = (): HTMLCanvasElement => host.querySelector("canvas")!;
const editor = (): HTMLElement => host.querySelector<HTMLElement>("[contenteditable]")!;
const drag = async (on: Element, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> => {
  await userEvent.dragAndDrop(on, on, { sourcePosition: from, targetPosition: to } as Positioned);
  await settle();
};

/** The box of what is painted on the canvas, in CSS pixels from its corner. */
function inkOf(): { left: number; top: number; right: number; bottom: number } {
  const { width, height } = canvas();
  const { data } = canvas().getContext("2d")!.getImageData(0, 0, width, height);
  let [left, top, right, bottom] = [width, height, 0, 0];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3]! < 60) continue;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
    }
  }
  const dpr = width / canvas().getBoundingClientRect().width;
  return { left: left / dpr, top: top / dpr, right: right / dpr, bottom: bottom / dpr };
}

/**
 * The box of the words in an element. Without the spaces: the one a line is wrapped at hangs past the line's last letter,
 * and a range counts it, while the canvas has nothing there.
 */
function lettersOf(element: HTMLElement): { left: number; top: number; right: number; bottom: number } {
  const rects: DOMRect[] = [];
  const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    for (const { 0: word, index } of node.textContent!.matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + word.length);
      rects.push(...range.getClientRects());
    }
  }
  return {
    left: Math.min(...rects.map((rect) => rect.left)),
    top: Math.min(...rects.map((rect) => rect.top)),
    right: Math.max(...rects.map((rect) => rect.right)),
    bottom: Math.max(...rects.map((rect) => rect.bottom)),
  };
}

describe("the canvas", () => {
  it("covers its page, and paints a mark where it was drawn, also after a zoom", async () => {
    const docRef = createRef<Doc>();
    const page = (scale: number) => (
      <PageAnnotationLayer docRef={docRef} pageWidth={300} pageHeight={200} scale={scale} tool="rect" style={{ stroke: "none", strokeWidth: 0, fill: "#f00", fillOpacity: 1 }} />
    );
    render(page(1));
    await settle();
    await drag(canvas(), { x: 50, y: 40 }, { x: 150, y: 90 });
    docRef.current!.clearSelection();
    render(page(2));
    await settle();
    const box = canvas().getBoundingClientRect();
    expect([box.width, box.height]).toEqual([600, 400]);
    const ink = inkOf();
    expect(Math.abs(ink.left - 100)).toBeLessThanOrEqual(2);
    expect(Math.abs(ink.bottom - 180)).toBeLessThanOrEqual(2);
  });

  it("fills its parent and follows it", async () => {
    render(<DoodlCanvas />);
    await settle();
    expect(canvas().getBoundingClientRect()).toMatchObject({ width: 600, height: 400 });
    host.style.width = "450px";
    await settle(5);
    expect(canvas().getBoundingClientRect().width).toBe(450);
  });

  it("paints a highlight as a box with straight edges", async () => {
    const mark = createTextMarkup({ kind: "highlight", rects: [{ x: 50, y: 50, width: 200, height: 20 }], text: "", style: { fill: "#f00", fillOpacity: 1 } });
    render(<PageAnnotationLayer pageWidth={300} pageHeight={200} scale={1} shapes={[mark]} />);
    await settle();
    const ink = inkOf();
    expect(ink).toEqual({ left: 50, top: 50, right: 250, bottom: 70 });
  });
});

describe("the text editor", () => {
  const texts: Record<string, Partial<TextShape>> = {
    "one line": {},
    "several lines": { text: "Several\nlines of\ntext" },
    wrapped: { text: "Words that wrap at the width of the text", maxWidth: 120, lineHeight: 1.5 },
    centred: { text: "In the\nmiddle of it", textAlign: "center" },
    right: { textAlign: "right" },
  };

  for (const [name, fields] of Object.entries(texts)) {
    it(`has its letters where the canvas has them: ${name}`, async () => {
      const shape = createText({ id: "t", text: "One line", x: 200, y: 100, fontSize: 24, fontFamily: "Arial, sans-serif", ...fields });
      const doc = createAnnotationDocument({ pages: [{ id: "main", shapes: [shape] }] });
      render(<PageAnnotationLayer doc={doc} pageWidth={600} pageHeight={400} scale={1} />);
      await settle();
      const ink = inkOf();
      const { cx, cy } = doc.schema.getDef("text")!.getOBB(shape);
      await userEvent.dblClick(canvas(), { position: { x: cx, y: cy } } as Parameters<typeof userEvent.dblClick>[1]);
      await settle();
      const letters = lettersOf(editor());
      const origin = canvas().getBoundingClientRect();
      // (the line boxes are higher than the letters, and as wide)
      expect(Math.abs(letters.left - origin.left - ink.left)).toBeLessThanOrEqual(3);
      expect(Math.abs(letters.right - origin.left - ink.right)).toBeLessThanOrEqual(3);
      expect(letters.top - origin.top).toBeLessThanOrEqual(ink.top + 1);
      expect(letters.bottom - origin.top).toBeGreaterThanOrEqual(ink.bottom - 1);
      expect(Math.abs((letters.top + letters.bottom) / 2 - origin.top - (ink.top + ink.bottom) / 2)).toBeLessThanOrEqual(5);
    });
  }

  it("types several lines with Shift+Enter, and does not scroll the page by End", async () => {
    document.body.style.height = "4000px";
    const ref = createRef<DoodlCanvasRef>();
    render(<DoodlCanvas ref={ref} initialTool="text" />);
    await settle();
    await userEvent.click(canvas(), { position: { x: 100, y: 100 } } as Parameters<typeof userEvent.click>[1]);
    await settle();
    expect(document.activeElement).toBe(editor());
    await userEvent.keyboard("first{Shift>}{Enter}{/Shift}second{End}{Enter}");
    await settle();
    expect(ref.current!.doc.getPageSnapshot("main")).toMatchObject([{ text: "first\nsecond", x: 100, y: 100 }]);
    expect(window.scrollY).toBe(0);
    document.body.style.height = "";
  });
});

describe("text markup", () => {
  it("marks the words of a real drag", async () => {
    const ref = createRef<DoodlCanvasRef>();
    render(
      <DoodlCanvas
        ref={ref}
        initialTool="text-underline"
        withTextLayer
        textLayerContent={<p style={{ position: "absolute", left: 40, top: 60, margin: 0, font: "20px/30px monospace" }}>Some words to mark</p>}
      />
    );
    await settle();
    const { doc, textLayer } = ref.current!;
    await drag(textLayer!, { x: 41, y: 75 }, { x: 40 + 10 * 12.05, y: 75 });
    const [mark] = doc.getPageSnapshot("main");
    expect(mark).toMatchObject({ type: "text-markup", kind: "underline", text: "Some words" });
    expect(getSelection()!.isCollapsed).toBe(true);
    doc.undo();
    expect(doc.getPageSnapshot("main")).toHaveLength(0);
  });
});
