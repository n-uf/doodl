/**
 * The text marker and the eraser by touch on a PDF page (real Chromium, a real
 * PDF, real touch input), in a scrollable box like the studio on a phone.
 *
 * A finger drag across words with the marker makes the highlight a mouse drag
 * over the same words makes (same rects, same text) and the box does not
 * scroll; a touch the browser cancels makes none; the eraser by finger removes
 * a highlight; with Select a finger drag over the text scrolls the box and
 * makes nothing; the mouse drag still highlights.
 *
 * The touches are CDP `Input.dispatchTouchEvent`s with touch emulation on.
 */

/// <reference types="@vitest/browser/providers/playwright" />

import { cdp } from "@vitest/browser/context";
import { isPersisted, registerBuiltinShapes, type DrawShape, type DrawTool } from "@n-uf/doodl";
import { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { Document, pdfjs } from "react-pdf";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { PdfAnnotationPage } from "../components/pdf-annotation-page";
import { makePdf, pageText, until } from "./pdf-fixture";

registerBuiltinShapes();

const SCALE = 1.5;
/** The visible height of the scrolling box: the two pages (300 px each) are taller */
const BOX = 260;
const TEXT = pageText(1);

const nextFrames = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  }
  await new Promise((resolve) => setTimeout(resolve, 60));
};

let shapes: DrawShape[] = [];
/** How often each page reported a change of its shapes */
let changes = { 1: 0, 2: 0 };
let file: { data: Uint8Array };

function Harness({ tool }: { tool: DrawTool }) {
  const [own, setOwn] = useState<DrawShape[]>([]);
  shapes = own;
  return (
    <Document file={file}>
      {[1, 2].map((n) => (
        <PdfAnnotationPage
          key={n}
          pageNumber={n}
          scale={SCALE}
          tool={tool}
          shapes={n === 1 ? own : []}
          onShapesChange={(next) => {
            changes[n as 1 | 2]++;
            if (n === 1) setOwn(next.filter((s) => isPersisted(s.behavior)));
          }}
        />
      ))}
    </Document>
  );
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;
type Cdp = ReturnType<typeof cdp>;
let session: Cdp;

beforeAll(async () => {
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
  session = cdp();
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
});

afterAll(async () => {
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: false });
});

afterEach(() => {
  root?.unmount();
  host?.remove();
  root = host = null;
});

const pageEl = (n: number): HTMLElement | undefined =>
  host?.querySelectorAll<HTMLElement>("[data-doodl-page]")[n - 1];
const layerCanvas = (n: number): HTMLCanvasElement | null =>
  pageEl(n)?.querySelector<HTMLCanvasElement>("canvas:not(.react-pdf__Page__canvas)") ?? null;
const textLayer = (): HTMLElement => pageEl(1)!.querySelector<HTMLElement>(".textLayer")!;
const marks = (): DrawShape[] => shapes.filter((s) => s.type === "text-highlight");
const textOf = (s: DrawShape): string => (s as unknown as { text: string }).text;
const rectsOf = (s: DrawShape): unknown => (s as unknown as { rects: unknown }).rects;

async function mount(tool: DrawTool, box = BOX): Promise<void> {
  shapes = [];
  changes = { 1: 0, 2: 0 };
  file = { data: makePdf(2) };
  host = document.createElement("div");
  host.style.cssText = `position:absolute;left:0;top:0;width:700px;height:${box}px;overflow:auto`;
  document.body.appendChild(host);
  root = createRoot(host);
  flushSync(() => root!.render(<Harness tool={tool} />));
  await until(
    () =>
      pageEl(1) &&
      pageEl(2) &&
      layerCanvas(1) &&
      layerCanvas(2) &&
      pageEl(1)!.querySelector(".textLayer span") &&
      pageEl(2)!.querySelector(".textLayer span")
  );
  await nextFrames(6);
  // PDF.js text-layer spans use the fallback font (the PDF's own font is not
  // used for the text), whose glyph box is taller than the span's line box
  // (line-height 1): a selection rect starts 3 px above its span, and the
  // selection validation drops it (`SELECTION_OVERLAP_TOLERANCE` = 2 px,
  // selection-rect-validation.ts), mouse drag or touch alike. That is an
  // existing tolerance issue, tracked separately; here the span box is made as
  // tall as the glyphs so the test is about the touch path.
  for (const s of host.querySelectorAll<HTMLElement>(".textLayer span")) s.style.lineHeight = "normal";
}

async function setTool(tool: DrawTool): Promise<void> {
  flushSync(() => root!.render(<Harness tool={tool} />));
  await nextFrames(3);
}

/** Page-1-relative point at character `i` of the first line (the left edge of the character, plus 1 px) */
function pointAt(i: number): [number, number] {
  const span = [...textLayer().querySelectorAll<HTMLElement>("span")].find((s) =>
    s.textContent?.includes(TEXT)
  )!;
  const node = span.firstChild!;
  const range = document.createRange();
  range.setStart(node, i);
  range.setEnd(node, Math.min(i + 1, TEXT.length));
  const r = range.getBoundingClientRect();
  const c = layerCanvas(1)!.getBoundingClientRect();
  return [r.left - c.left + 1, r.top - c.top + r.height / 2];
}

interface Pt {
  x: number;
  y: number;
}

/** Page-1-relative (x, y) to the main frame's viewport (the test runs in an iframe) */
function toViewport(x: number, y: number): Pt {
  const r = layerCanvas(1)!.getBoundingClientRect();
  const frame = window.frameElement?.getBoundingClientRect();
  const k = frame ? frame.width / window.innerWidth : 1;
  return { x: (frame?.left ?? 0) + (r.left + x) * k, y: (frame?.top ?? 0) + (r.top + y) * k };
}

type TouchType = "touchStart" | "touchMove" | "touchEnd" | "touchCancel";

const touch = (type: TouchType, at?: Pt): Promise<unknown> =>
  session.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: type === "touchEnd" || type === "touchCancel" || !at ? [] : [{ x: at.x, y: at.y, id: 1 }],
  });

async function swipe(
  a: [number, number],
  b: [number, number],
  { steps = 10, end = "touchEnd" as TouchType } = {}
): Promise<void> {
  const from = toViewport(...a);
  const to = toViewport(...b);
  await touch("touchStart", from);
  for (let i = 1; i <= steps; i++) {
    await touch("touchMove", {
      x: from.x + ((to.x - from.x) * i) / steps,
      y: from.y + ((to.y - from.y) * i) / steps,
    });
    await new Promise((r) => setTimeout(r, 16));
  }
  await touch(end);
  await nextFrames(4);
}

/** A mouse drag from `a` to `b` (touch emulation off meanwhile: a mouse is a mouse then) */
async function drag(a: [number, number], b: [number, number]): Promise<void> {
  const send = (type: "mouseMoved" | "mousePressed" | "mouseReleased", p: Pt, buttons: number) =>
    session.send("Input.dispatchMouseEvent", {
      type,
      x: p.x,
      y: p.y,
      pointerType: "mouse",
      // a move with a button down carries that button, or nothing is dragged
      ...(type === "mouseMoved" && !buttons
        ? null
        : { button: "left", clickCount: type === "mouseMoved" ? 0 : 1 }),
      buttons,
    });
  const from = toViewport(...a);
  const to = toViewport(...b);
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await send("mouseMoved", from, 0);
  await send("mousePressed", from, 1);
  for (let i = 1; i <= 8; i++) {
    await send(
      "mouseMoved",
      { x: from.x + ((to.x - from.x) * i) / 8, y: from.y + ((to.y - from.y) * i) / 8 },
      1
    );
  }
  await send("mouseReleased", to, 0);
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
  await nextFrames(4);
}

/** "text" to the end of "layer" in "Hello text layer" (inside its last character) */
const FROM = (): [number, number] => pointAt(6);
const TO = (): [number, number] => {
  const [x, y] = pointAt(TEXT.length - 1);
  return [x + 9, y];
};

// ---------------------------------------------------------------------------

describe("The text marker and the eraser by touch on a PDF page", () => {
  it("a finger drag across words makes the highlight a mouse drag makes", async () => {
    await mount("text-highlight");
    expect(textLayer().style.touchAction).toBe("none");
    await drag(FROM(), TO());
    const byMouse = marks();
    expect(byMouse).toHaveLength(1);
    expect(textOf(byMouse[0]!)).toBe("text layer");

    root!.unmount();
    host!.remove();
    root = host = null;
    await mount("text-highlight");
    expect(marks()).toHaveLength(0);
    await swipe(FROM(), TO());
    const byTouch = marks();
    expect(byTouch).toHaveLength(1);
    expect(textOf(byTouch[0]!)).toBe("text layer");
    expect(rectsOf(byTouch[0]!)).toStrictEqual(rectsOf(byMouse[0]!));
    expect(host!.scrollTop).toBe(0);
  });

  it("page 2 stays inert: a drag on page 1 makes no change on page 2", async () => {
    await mount("text-highlight", 700);
    await swipe(FROM(), TO());
    expect(marks()).toHaveLength(1);
    expect(changes[1]).toBeGreaterThan(0);
    expect(changes[2]).toBe(0);
  });

  it("a drag that runs on past page 1 into page 2's text still highlights page 1's words", async () => {
    await mount("text-highlight", 700);
    const span2 = [...pageEl(2)!.querySelectorAll<HTMLElement>(".textLayer span")].find((s) =>
      s.textContent?.includes(pageText(2))
    )!;
    const r2 = span2.getBoundingClientRect();
    const c1 = layerCanvas(1)!.getBoundingClientRect();
    const [x, y] = FROM();
    // the middle of page 2's line, in page-1 coordinates
    await swipe([x, y], [r2.left - c1.left + 60, r2.top - c1.top + r2.height / 2], { steps: 20 });
    expect(marks()).toHaveLength(1);
    // and the text of page 2 is not in it
    expect(textOf(marks()[0]!).trim()).toBe("text layer");
    expect(changes[2]).toBe(0);
  });

  /**
   * What browsers answer for a point in the empty part of the text layer, whose spans are all
   * positioned: Chromium up to 150 (the one Playwright 1.58 brings is 145) names the layer
   * itself, offset 0; newer ones the nearest text, or `.endOfContent` further down.
   */
  const ANSWERS: [string, (layer: Element) => { offsetNode: Node; offset: number } | null][] = [
    ["the layer itself (Chromium up to 150)", (layer) => ({ offsetNode: layer, offset: 0 })],
    [".endOfContent", (layer) => ({ offsetNode: layer.querySelector(".endOfContent")!, offset: 0 })],
    ["nothing", () => null],
  ];

  for (const [name, answer] of ANSWERS) {
    describe(`the browser names ${name} where the finger is over no letter`, () => {
      const doc = document as unknown as Record<"caretPositionFromPoint", (x: number, y: number, o?: unknown) => unknown>;
      let missed = 0;
      beforeEach(() => {
        missed = 0;
        const real = doc.caretPositionFromPoint.bind(document);
        doc.caretPositionFromPoint = (x, y, o) => {
          const layer = document.elementFromPoint(x, y);
          if (!layer?.matches(".textLayer, .endOfContent")) return real(x, y, o);
          missed++;
          return answer(layer.closest(".textLayer")!);
        };
      });
      afterEach(() => {
        delete (document as Partial<Document>).caretPositionFromPoint;
        expect(missed).toBeGreaterThan(0);
      });
      const made = (): string[] => marks().map((mark) => textOf(mark).trim());

      it("a drag that runs on into page 2's text highlights to the end of page 1's", async () => {
        await mount("text-highlight", 700);
        const r2 = [...pageEl(2)!.querySelectorAll<HTMLElement>(".textLayer span")]
          .find((s) => s.textContent?.includes(pageText(2)))!
          .getBoundingClientRect();
        const c1 = layerCanvas(1)!.getBoundingClientRect();
        await swipe(FROM(), [r2.left - c1.left + 60, r2.top - c1.top + r2.height / 2], { steps: 20 });
        expect(made()).toEqual(["text layer"]);
        expect(changes[2]).toBe(0);
      });

      it("past the end of the line, and past its start: to that end of it", async () => {
        await mount("text-highlight");
        const [x, y] = TO();
        await swipe(FROM(), [x + 60, y]);
        expect(made()).toEqual(["text layer"]);
        const [left] = pointAt(0);
        await setTool("text-unhighlight");
        await swipe(pointAt(0), [x + 60, y]);
        expect(made()).toEqual([]);
        await setTool("text-highlight");
        await swipe(FROM(), [left - 30, y]);
        expect(made()).toEqual(["Hello"]);
      });

      it("up over the line: to the start of the text", async () => {
        await mount("text-highlight");
        const [x, y] = FROM();
        await swipe([x, y], [x + 40, y - 60]);
        expect(made()).toEqual(["Hello"]);
      });
    });
  }

  it("a touch the browser cancels mid-drag makes no highlight", async () => {
    await mount("text-highlight");
    await swipe(FROM(), TO(), { steps: 5, end: "touchCancel" });
    expect(marks()).toHaveLength(0);
    expect(window.getSelection()!.isCollapsed).toBe(true);
    await swipe(FROM(), TO());
    expect(marks()).toHaveLength(1);
  });

  it("the eraser by finger removes a highlight", async () => {
    await mount("text-highlight");
    await swipe(pointAt(0), TO());
    expect(marks()).toHaveLength(1);
    await setTool("text-unhighlight");
    expect(textLayer().style.touchAction).toBe("none");
    await swipe(pointAt(0), TO());
    expect(marks()).toHaveLength(0);
  });

  it("with Select a finger drag over the text scrolls the box and makes nothing", async () => {
    await mount("select");
    expect(textLayer().style.touchAction).toBe("");
    const [x, y] = FROM();
    await swipe([x, y], [x, y - 200]);
    expect(host!.scrollTop).toBeGreaterThan(40);
    expect(shapes).toHaveLength(0);
    expect(window.getSelection()!.isCollapsed).toBe(true);
  });

  it("a tool change takes the touch-action off the text layer", async () => {
    await mount("text-highlight");
    expect(textLayer().style.touchAction).toBe("none");
    await setTool("rect");
    expect(textLayer().style.touchAction).toBe("");
  });

  it("the mouse path is unchanged: a mouse drag highlights", async () => {
    await mount("text-highlight");
    await drag(FROM(), TO());
    expect(marks()).toHaveLength(1);
  });
});
