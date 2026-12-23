/**
 * The text marker over large type on a PDF page: a real mouse, a real PDF.
 *
 * PDF.js sets the text layer in a fallback font with `line-height: 1`, so the
 * letters' box is taller than the span's and starts above it, by more the larger
 * the type (about 3 px at 40 px in a Latin font, more in fonts with tall
 * letters). A selection has the letters' box. The marker compared it with the
 * span's and allowed 2 px, so a title could not be marked, nor ordinary text
 * once the page was zoomed in, unless a line close above it covered for it.
 *
 * Only Playwright's mouse is used, nothing of Chromium's own, so the file also
 * passes in Firefox and WebKit.
 */

import { userEvent } from "vitest/browser";
import { isPersisted, registerBuiltinShapes, type DrawShape, type DrawTool } from "@n-uf/doodl";
import { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { Document, pdfjs } from "react-pdf";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { PdfAnnotationPage } from "../components/pdf-annotation-page";
import { makePdf, until } from "./pdf-fixture";

registerBuiltinShapes();

type Mark = DrawShape & { text: string; rects: { x: number; y: number; width: number; height: number }[] };

/** A title over two lines of body text; 40 and 12 pt */
const TITLE = "Big title";
const BODY = ["First line of the text", "Second line of the text"] as const;
const PAGE =
  `BT /F1 40 Tf 30 130 Td (${TITLE}) Tj ET ` +
  `BT /F1 12 Tf 30 80 Td (${BODY[0]}) Tj 0 -16 Td (${BODY[1]}) Tj ET`;

let shapes: DrawShape[] = [];
let root: Root | null = null;
let host: HTMLDivElement | null = null;
let file: { data: Uint8Array };

function Harness({ tool, scale }: { tool: DrawTool; scale: number }) {
  const [own, setOwn] = useState<DrawShape[]>([]);
  shapes = own;
  return (
    <Document file={file}>
      <PdfAnnotationPage
        pageNumber={1}
        scale={scale}
        tool={tool}
        shapes={own}
        onShapesChange={(next) => setOwn(next.filter((s) => isPersisted(s.behavior)))}
      />
    </Document>
  );
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
  await new Promise((resolve) => setTimeout(resolve, 60));
};

const page = (): HTMLElement => host!.querySelector<HTMLElement>("[data-doodl-page]")!;
const marks = (): Mark[] => shapes.filter((s) => s.type === "text-highlight") as Mark[];
const leftSelected = (): string => window.getSelection()!.toString();
const spanOf = (text: string): HTMLElement | undefined =>
  [...host!.querySelectorAll<HTMLElement>(".textLayer span:not(.markedContent)")].find((s) => s.textContent === text);

async function setTool(tool: DrawTool, scale = 1): Promise<void> {
  flushSync(() => root!.render(<Harness tool={tool} scale={scale} />));
  await settle();
}

async function mount({ content = PAGE, scale = 1, toUnicode = "", rotate = 0 } = {}): Promise<void> {
  shapes = [];
  file = { data: makePdf(1, { content, toUnicode, rotate }) };
  host = document.createElement("div");
  host.style.cssText = "position:absolute;left:0;top:0";
  document.body.appendChild(host);
  root = createRoot(host);
  flushSync(() => root!.render(<Harness tool="text-highlight" scale={scale} />));
  await until(() => host!.querySelector(".textLayer span") && page().querySelector("canvas:not(.react-pdf__Page__canvas)"));
  await settle();
}

beforeAll(() => {
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
});

afterEach(() => {
  root?.unmount();
  host?.remove();
  root = host = null;
  window.getSelection()?.removeAllRanges();
});

/** The box of the letters `from` to `to` of a line */
function letters(text: string, from = 0, to = text.length): DOMRect {
  const range = document.createRange();
  range.setStart(spanOf(text)!.firstChild!, from);
  range.setEnd(spanOf(text)!.firstChild!, to);
  return range.getBoundingClientRect();
}

type Point = [x: number, y: number];

/** A mouse drag between two points of the window */
async function drag([x1, y1]: Point, [x2, y2]: Point, steps = 12): Promise<void> {
  const { left, top } = page().getBoundingClientRect();
  await userEvent.dragAndDrop(page(), page(), {
    sourcePosition: { x: x1 - left, y: y1 - top },
    targetPosition: { x: x2 - left, y: y2 - top },
    force: true,
    steps,
  });
  await settle();
}

/** From inside the first letter of a line to inside its last one, a part `down` its height */
const across = (text: string, down = 0.5): [Point, Point] => {
  const box = letters(text);
  const y = box.top + box.height * down;
  return [
    [box.left + 1, y],
    [box.right - 1, y],
  ];
};

describe("The text marker over large type on a PDF page", () => {
  it("marks a title, the whole of its letters, and leaves nothing selected", async () => {
    await mount();
    await drag(...across(TITLE));
    expect(marks().map((m) => m.text)).toEqual([TITLE]);
    expect(leftSelected()).toBe("");

    const [rect] = marks()[0]!.rects;
    const box = letters(TITLE);
    const { left, top } = page().getBoundingClientRect();
    expect(marks()[0]!.rects).toHaveLength(1);
    expect(Math.abs(rect!.x - (box.left - left))).toBeLessThan(1.5);
    expect(Math.abs(rect!.y - (box.top - top))).toBeLessThan(1.5);
    expect(Math.abs(rect!.width - box.width)).toBeLessThan(2);
    expect(Math.abs(rect!.height - box.height)).toBeLessThan(1.5);
  });

  it("however the drag goes: backwards, in one jump, high or low in the letters", async () => {
    await mount();
    const [from, to] = across(TITLE);
    for (const [a, b, steps] of [
      [to, from, 12],
      [from, to, 1],
      [...across(TITLE, 0.2), 12],
      [...across(TITLE, 0.85), 12],
    ] as [Point, Point, number][]) {
      await setTool("text-highlight");
      await drag(a, b, steps);
      expect(marks().map((m) => m.text)).toEqual([TITLE]);
      expect(leftSelected()).toBe("");
      await setTool("text-unhighlight");
      await drag(from, to);
      expect(marks()).toEqual([]);
      expect(leftSelected()).toBe("");
    }
  });

  it("a double click marks one word of it", async () => {
    await mount();
    const box = letters(TITLE, 5, 6);
    const { left, top } = page().getBoundingClientRect();
    await userEvent.dblClick(page(), {
      position: { x: box.left + box.width / 2 - left, y: box.top + box.height / 2 - top },
      force: true,
    });
    await settle();
    expect(marks().map((m) => m.text.trim())).toEqual(["title"]);
    expect(leftSelected()).toBe("");
  });

  it("a right click on the page leaves text selected beside it", async () => {
    await mount();
    const aside = document.createElement("p");
    aside.textContent = "an article";
    aside.style.cssText = "position:absolute;left:10px;top:400px";
    host!.append(aside);
    window.getSelection()!.selectAllChildren(aside);
    // Under the title, over no letter. (The events alone: on a real right click
    // Firefox keeps the selection, Chromium and WebKit drop it themselves, and
    // the menu WebKit opens would block the tests after this one)
    const { left, bottom } = letters(TITLE);
    const layer = host!.querySelector(".textLayer")!;
    for (const type of ["mousedown", "mouseup"])
      layer.dispatchEvent(
        new MouseEvent(type, { bubbles: true, button: 2, clientX: left + 100, clientY: bottom + 8 })
      );
    await settle();
    expect(leftSelected()).toBe("an article");
    expect(marks()).toEqual([]);
  });

  it("ordinary text on a page zoomed in", async () => {
    await mount({ scale: 4 });
    await drag(...across(BODY[0]));
    expect(marks().map((m) => m.text)).toEqual([BODY[0]]);
    expect(leftSelected()).toBe("");
  });

  it("from the title into the text: a mark per line, and none on the line after", async () => {
    await mount();
    await drag(across(TITLE)[0], across(BODY[0])[1]);
    expect(marks()).toHaveLength(1);
    expect(marks()[0]!.text.replace(/\s+/g, " ")).toBe(`${TITLE} ${BODY[0]}`);
    expect(marks()[0]!.rects).toHaveLength(2);
    expect(leftSelected()).toBe("");
  });

  it("two lines of large type, one close under the other", async () => {
    await mount({ content: "BT /F1 40 Tf 30 130 Td (Upper line) Tj 0 -42 Td (Lower line) Tj ET" });
    await drag(across("Upper line")[0], across("Lower line")[1]);
    expect(marks()).toHaveLength(1);
    expect(marks()[0]!.rects).toHaveLength(2);
    expect(leftSelected()).toBe("");
  });

  it("a title in another script (whose fallback font is taller)", async () => {
    // the codes a to z are read as the Devanagari letters from U+0915 on
    await mount({
      content: "BT /F1 30 Tf 30 100 Td (abcdefgh) Tj ET",
      toUnicode: "1 begincodespacerange <00> <ff> endcodespacerange 1 beginbfrange <61> <7a> <0915> endbfrange",
    });
    const title = String.fromCharCode(...Array.from("abcdefgh", (_, i) => 0x915 + i));
    await until(() => spanOf(title));
    await drag(...across(title));
    expect(marks().map((m) => m.text)).toEqual([title]);
    expect(leftSelected()).toBe("");
  });
});
