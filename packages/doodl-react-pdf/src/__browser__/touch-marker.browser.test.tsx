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

/// <reference types="@vitest/browser-playwright" />

import { cdp } from "vitest/browser";
import { isPersisted, registerBuiltinShapes, type DrawShape, type DrawTool } from "@n-uf/doodl";
import { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { Document, pdfjs } from "react-pdf";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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
/** The pages' scale: `SCALE`, or a phone's for one test */
let scale = SCALE;

function Harness({ tool }: { tool: DrawTool }) {
  const [own, setOwn] = useState<DrawShape[]>([]);
  shapes = own;
  return (
    <Document file={file}>
      {[1, 2].map((n) => (
        <PdfAnnotationPage
          key={n}
          pageNumber={n}
          scale={scale}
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

async function mount(tool: DrawTool, box = BOX, data = makePdf(2), zoom = SCALE): Promise<void> {
  scale = zoom;
  shapes = [];
  changes = { 1: 0, 2: 0 };
  file = { data };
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

  it("the pointer over the words is the tool's own, not the text cursor of react-pdf's CSS", async () => {
    // (as the browser reads it back, at the middle of a letter and on a spot without text)
    const over = (): string[] => {
      const c = layerCanvas(1)!.getBoundingClientRect();
      const [x, y] = FROM();
      return [y, y - 40].map((at) => getComputedStyle(document.elementFromPoint(c.left + x, c.top + at)!).cursor);
    };
    await mount("text-highlight");
    const marker = over();
    expect(marker[0]).toMatch(/^url\("data:image\/svg\+xml,.*"\) 6 21, text$/);
    expect(marker[1]).toBe(marker[0]);
    await setTool("text-unhighlight");
    const eraser = over();
    expect(eraser[0]).toMatch(/^url\(.*\) 6 21, text$/);
    expect(eraser[0]).not.toBe(marker[0]);
    expect(eraser[1]).toBe(eraser[0]);
    await setTool("rect");
    expect(over()[0]).toMatch(/^url\(.*\) 10 10, crosshair$/); // the canvas is over the words again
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
   * positioned: Chromium (145, the one Playwright 1.58 brings, and 159 alike) names the layer
   * itself, offset 0; others may name `.endOfContent`, or nothing.
   */
  const ANSWERS: [string, (layer: Element) => { offsetNode: Node; offset: number } | null][] = [
    ["the layer itself (Chromium)", (layer) => ({ offsetNode: layer, offset: 0 })],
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

      /** The middle of a letter of page 1, page-1-relative */
      const letter = (line: string, i: number): [number, number] => {
        const node = [...textLayer().querySelectorAll("span")].find((s) => s.textContent === line)!.firstChild!;
        const range = document.createRange();
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const r = range.getBoundingClientRect();
        const c = layerCanvas(1)!.getBoundingClientRect();
        return [r.left - c.left + r.width / 2, r.top - c.top + r.height / 2];
      };
      /** What a finger has selected after a drag, before it lifts */
      const selected = async (a: [number, number], b: [number, number]): Promise<string> => {
        const [from, to] = [toViewport(...a), toViewport(...b)];
        await touch("touchStart", from);
        for (let i = 1; i <= 10; i++) {
          await touch("touchMove", { x: from.x + ((to.x - from.x) * i) / 10, y: from.y + ((to.y - from.y) * i) / 10 });
        }
        await nextFrames(2);
        const text = window.getSelection()!.toString().replace(/\s+/g, " ").trim();
        await touch("touchEnd");
        await nextFrames(2);
        return text;
      };

      const LINES = "BT /F1 20 Tf 80 120 Td (First line) Tj 0 -30 Td (Last line) Tj ET";
      // (the same lines drawn sideways, as landscape pages are: upright once turned)
      const SIDEWAYS = "BT /F1 20 Tf 0 1 -1 0 120 40 Tm (First line) Tj 0 1 -1 0 150 40 Tm (Last line) Tj ET";
      const TURNED: [string, { content: string; rotate: number }][] = [
        ["turned by 90 degrees", { content: LINES, rotate: 90 }],
        ["turned by 180 degrees", { content: LINES, rotate: 180 }],
        ["turned by 270 degrees", { content: LINES, rotate: 270 }],
        ["turned by 90 degrees, its text drawn sideways", { content: SIDEWAYS, rotate: 90 }],
      ];
      for (const [how, page] of TURNED) {
        it(`a page ${how}: after the last line to its end, before the first one to its start`, async () => {
          await mount("text-highlight", 700, makePdf(2, page));
          const [x, y] = letter("First line", 6);
          const [x1, y1] = letter("First line", 0);
          const [x2, y2] = letter("Last line", 0);
          // 1.6 line distances on from the last line, and as far back from the first
          const [dx, dy] = [x2 - x1, y2 - y1];
          expect(await selected([x, y], [x + dx * 2.6, y + dy * 2.6])).toMatch(/^l?ine ?Last line$/);
          expect(await selected([x, y], [x - dx * 1.6, y - dy * 1.6])).toMatch(/^First l?$/);
        });
      }

      it("a watermark across the page: the end does not jump into it", async () => {
        const mark = "BT /F1 36 Tf 0.707 0.707 -0.707 0.707 90 20 Tm (SAMPLE) Tj ET ";
        const lines = "BT /F1 14 Tf 30 180 Td (First line) Tj 0 -20 Td (Last line) Tj ET";
        for (const content of [mark + lines, lines + mark]) {
          await mount("text-highlight", 700, makePdf(2, { content }));
          const [x, y] = letter("First line", 0);
          // under the last line, in the box around the watermark but not on its letters
          const box = [...textLayer().querySelectorAll("span")]
            .find((s) => s.textContent === "SAMPLE")!
            .getBoundingClientRect();
          const c = layerCanvas(1)!.getBoundingClientRect();
          await swipe([x - 4, y], [box.left - c.left + 8, box.top - c.top + box.height / 2]);
          expect(made().map((text) => text.replace(/\s+/g, " "))).toEqual(["First line Last line"]);
          root!.unmount();
          host!.remove();
        }
      });

      it("a watermark on top of the lines: the end does not jump into it between them", async () => {
        const lines = "BT /F1 14 Tf 30 140 Td (First line of the text) Tj 0 -30 Td (Second line of the text) Tj ET";
        const mark = " BT /F1 60 Tf 0.707 0.707 -0.707 0.707 70 20 Tm (SAMPLE) Tj ET";
        await mount("text-highlight", 700, makePdf(2, { content: lines + mark }));
        const [x, y] = letter("First line of the text", 0);
        const [right] = letter("First line of the text", 21);
        const [, y2] = letter("Second line of the text", 0);
        const c = layerCanvas(1)!.getBoundingClientRect();
        const spans = [...textLayer().querySelectorAll("span")];
        const sample = spans.find((s) => s.textContent === "SAMPLE")!;
        const second = spans.find((s) => s.textContent === "Second line of the text")!.firstChild;
        // a point between the lines, nearer the second, over no letter, where the second line's
        // middle is under the watermark (the band of it rises to the right: below its upper edge)
        let at: [number, number] | undefined;
        for (let px = x; px < right && !at; px += 1) {
          for (let k = 0.55; k < 0.85 && !at; k += 0.05) {
            const over = document.elementFromPoint(c.left + px, c.top + y2);
            const gap = document.elementFromPoint(c.left + px, c.top + y + (y2 - y) * k);
            if (over === sample && gap?.matches(".textLayer")) at = [px, y + (y2 - y) * k];
          }
        }
        expect(at).toBeDefined();
        const select = vi.spyOn(Selection.prototype, "setBaseAndExtent");
        await selected([x + 2, y], at!);
        const [, , end] = select.mock.lastCall!;
        select.mockRestore();
        expect(end).toBe(second);
      });

      it("right-to-left lines: left of a line its end, right of it its start", async () => {
        // (small letters read as Hebrew, capitals as Latin: the last line is Hebrew with an
        // English word inside, still right to left; the second line is in two pieces)
        const toUnicode = "3 beginbfrange <20> <20> <0020> <41> <5a> <0041> <61> <76> <05d0> endbfrange";
        const content =
          "BT /F1 14 Tf 60 150 Td (abcd efgh ijk) Tj ET BT /F1 14 Tf 60 120 Td (lmno pq) Tj ET " +
          "BT /F1 14 Tf 170 120 Td (rstu abc) Tj ET BT /F1 14 Tf 60 90 Td (abcd HELLO efgh) Tj ET";
        await mount("text-highlight", 700, makePdf(2, { content, toUnicode }));
        const spans = [...textLayer().querySelectorAll("span")].filter((s) => s.textContent!.trim() && !s.children.length);
        expect(spans.map((s) => s.dir)).toEqual(["rtl", "rtl", "rtl", "rtl"]);
        const c = layerCanvas(1)!.getBoundingClientRect();
        const [one, left, right, mixed] = spans.map((s) => {
          const r = s.getBoundingClientRect();
          return { left: r.left - c.left, right: r.right - c.left, y: (r.top + r.bottom) / 2 - c.top };
        });
        const text = (i: number): [Text, number] => [spans[i]!.firstChild as Text, (spans[i]!.firstChild as Text).length];
        const end = async (to: [number, number]): Promise<unknown[]> => {
          const select = vi.spyOn(Selection.prototype, "setBaseAndExtent");
          await selected([(one!.left + one!.right) / 2, one!.y], to);
          const [, , node, offset] = select.mock.lastCall!;
          select.mockRestore();
          return [node, offset];
        };
        for (const [i, line] of [[0, one!], [3, mixed!]] as const) {
          expect(await end([line.left - 20, line.y])).toEqual(text(i));
          expect(await end([line.right + 20, line.y])).toEqual([text(i)[0], 0]);
        }
        expect(await end([left!.left - 20, left!.y])).toEqual(text(1));
        expect(await end([right!.right + 20, right!.y])).toEqual([text(2)[0], 0]);
      });

      it("under the left one of two columns: the end of that column", async () => {
        const content =
          "BT /F1 14 Tf 20 170 Td (Left one) Tj 0 -20 Td (Left two) Tj ET " +
          "BT /F1 14 Tf 170 170 Td (Right one) Tj 0 -20 Td (Right two) Tj 0 -20 Td (Right three) Tj 0 -20 Td (Right four) Tj ET";
        await mount("text-highlight", 700, makePdf(2, { content }));
        const [x, y] = letter("Left one", 0);
        const [, level] = letter("Right three", 0);
        await swipe([x - 4, y], [x + 20, level]);
        expect(made().map((text) => text.replace(/\s+/g, " "))).toEqual(["Left one Left two"]);
        await setTool("text-unhighlight");
        await swipe([x - 4, y], [x + 20, level]);
        await setTool("text-highlight");
        const [, under] = letter("Right four", 0);
        await swipe([x - 4, y], [x + 20, under + 60]);
        expect(made().map((text) => text.replace(/\s+/g, " "))).toEqual(["Left one Left two"]);
      });

      /** Lines of words with wide gaps, at [left, up] in points: PDF.js makes a span of each word */
      const inPieces = (lines: [string[], number, number][]): string =>
        lines
          .map(([words, left, up]) => words.map((word, i) => `BT /F1 14 Tf ${left + i * 60} ${up} Td (${word}) Tj ET`))
          .flat()
          .join(" ");

      it("lines in pieces: below them to the end of the last line, above them to the start of the first", async () => {
        const content = inPieces([
          [["Alpha", "beta", "gamma", "delta"], 30, 120],
          [["One", "two", "three", "four"], 30, 100],
        ]);
        await mount("text-highlight", 700, makePdf(2, { content }));
        // under, and over, the first piece, a middle one and the last
        for (const [below, above] of [["One", "delta"], ["two", "beta"], ["four", "Alpha"]] as const) {
          const [x1, y1] = letter(below, 1);
          expect(await selected(letter("gamma", 0), [x1, y1 + 60])).toMatch(/^g?amma delta One two three four$/);
          const [x2, y2] = letter(above, 1);
          expect(await selected(letter("three", 4), [x2, y2 - 60])).toMatch(/^Alpha beta gamma delta One two three?$/);
        }
      });

      it("two columns of lines in pieces: to the end and the start of that column", async () => {
        const content = inPieces([
          [["Alpha", "beta"], 20, 140],
          [["gamma", "delta"], 20, 120],
          [["One", "two"], 170, 140],
          [["three", "four"], 170, 120],
        ]);
        await mount("text-highlight", 700, makePdf(2, { content }));
        const under = async (a: string, b: string, dy: number): Promise<string> => {
          const [x, y] = letter(b, 1);
          return selected(letter(a, dy > 0 ? 0 : a.length - 1), [x, y + dy]);
        };
        for (const word of ["gamma", "delta"]) expect(await under("beta", word, 60)).toMatch(/^b?eta gamma delta$/);
        for (const word of ["three", "four"]) expect(await under("two", word, 60)).toMatch(/^t?wo three four$/);
        for (const word of ["Alpha", "beta"]) expect(await under("gamma", word, -60)).toMatch(/^Alpha beta gamma?$/);
        for (const word of ["One", "two"]) expect(await under("three", word, -60)).toMatch(/^One two three?$/);
      });

      it("the box scrolls during the drag: the lines are where they are now", async () => {
        await mount("text-highlight", BOX, makePdf(2, { content: LINES }));
        const [x, y] = letter("First line", 6);
        const [, last] = letter("Last line", 0);
        // beside the first line, then, the page 50 px up, where the last line was
        await touch("touchStart", toViewport(x, y));
        await touch("touchMove", toViewport(x + 10, y));
        await touch("touchMove", toViewport(x + 150, y));
        const below = toViewport(x + 10, last);
        host!.scrollTop = 50;
        await nextFrames(2);
        await touch("touchMove", below);
        await nextFrames(2);
        const text = window.getSelection()!.toString().replace(/\s+/g, " ").trim();
        await touch("touchEnd");
        expect(text).toMatch(/^l?ine Last line$/);
      });

      it("text that can not be selected draws no end", async () => {
        await mount("text-highlight", 700, makePdf(2, { content: LINES + " BT /F1 20 Tf 80 60 Td (Fixed) Tj ET" }));
        const [x, y] = letter("First line", 6);
        const [x2, y2] = letter("Fixed", 1);
        const fixed = [...textLayer().querySelectorAll("span")].find((s) => s.textContent === "Fixed")!;
        fixed.style.userSelect = "none";
        const select = vi.spyOn(Selection.prototype, "setBaseAndExtent");
        await selected([x, y], [x2, y2 + 60]);
        const [, , end, offset] = select.mock.lastCall!;
        select.mockRestore();
        expect([end!.textContent, offset]).toEqual(["Last line", 9]);
      });

      it("on a phone, past the end of a line: its last letter too, a full stop or an l", async () => {
        // (10 pt at half size: the full stop and the l are under 2 px wide)
        const content = "BT /F1 10 Tf 40 150 Td (See the appendix.) Tj 0 -14 Td (A small detail) Tj 0 -14 Td (The end) Tj ET";
        await mount("text-highlight", 700, makePdf(2, { content }), 0.5);
        for (const [line, from, text] of [
          ["See the appendix.", 4, /^the appendix\.$/],
          ["A small detail", 2, /^small detail$/],
        ] as const) {
          const [x, y] = letter(line, from);
          const [x2] = letter(line, line.length - 1);
          for (const past of [1, 4, 20]) expect(await selected([x - 1, y], [x2 + past, y])).toMatch(text);
        }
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
