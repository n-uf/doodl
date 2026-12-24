/**
 * The text tools by finger and pen on a PDF page (real Chromium, a real PDF, real touch input), in a scrollable box:
 *
 * - by default a finger scrolls the box and marks nothing; a pen marks;
 * - with `textTouch` one finger marks and erases what it is dragged over, and the box stays; a second finger cancels.
 *
 * The touches are CDP `Input.dispatchTouchEvent`s with touch emulation on, the pen is `Input.dispatchMouseEvent` with
 * `pointerType: "pen"`.
 */

/// <reference types="@vitest/browser-playwright" />

import { cdp } from "vitest/browser";
import type { DoodlDocument } from "@n-uf/doodl";
import { createAnnotationDocument, type AnnotationShape } from "@n-uf/doodl-react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { Document, pdfjs } from "react-pdf";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { PdfAnnotationPage } from "../components/pdf-annotation-page";
import { makePdf, until } from "./pdf-fixture";

type Pt = { readonly x: number; readonly y: number };
let session: ReturnType<typeof cdp>;
let root: Root;
let host: HTMLDivElement;
let doc: DoodlDocument<AnnotationShape>;

beforeAll(async () => {
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
  session = cdp();
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
});
afterAll(async () => {
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: false });
});
beforeEach(() => {
  host = document.createElement("div");
  host.style.cssText = "position:absolute;left:0;top:0;width:700px;height:260px;overflow:auto";
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  root.unmount();
  host.remove();
});

const frames = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
  await new Promise((resolve) => setTimeout(resolve, 60));
};
const span = (): HTMLElement => host.querySelector<HTMLElement>(".textLayer span")!;

async function mount(textTouch?: boolean): Promise<void> {
  doc = createAnnotationDocument({ tool: "text-highlight" });
  const file = { data: makePdf(2) };
  flushSync(() =>
    root.render(
      <Document file={file}>
        {[1, 2].map((page) => (
          <PdfAnnotationPage key={page} pageNumber={page} scale={1.5} doc={doc} textTouch={textTouch} />
        ))}
      </Document>
    )
  );
  await until(() => host.querySelectorAll(".textLayer span").length >= 2 && host.querySelectorAll("[data-doodl-layer] canvas").length === 2);
  await frames();
}

/** The edge before a character of "Hello text layer", in the main frame's viewport (the test runs in an iframe). */
function before(char: number, dy = 0): Pt {
  const node = span().firstChild as Text;
  const range = document.createRange();
  range.setStart(node, Math.min(char, node.length - 1));
  range.setEnd(node, Math.min(char, node.length - 1) + 1);
  const box = range.getBoundingClientRect();
  const frame = window.frameElement!.getBoundingClientRect();
  const k = frame.width / window.innerWidth;
  return { x: frame.left + (char < node.length ? box.left + 1 : box.right - 1) * k, y: frame.top + (box.top + box.height / 2 + dy) * k };
}
const touch = (type: "touchStart" | "touchMove" | "touchEnd", ...points: Pt[]): Promise<unknown> =>
  session.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(({ x, y }, id) => ({ x, y, id })) });
const between = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

async function swipe(a: Pt, b: Pt): Promise<void> {
  await touch("touchStart", a);
  for (let i = 1; i <= 10; i++) {
    await touch("touchMove", between(a, b, i / 10));
    await new Promise((resolve) => setTimeout(resolve, 16));
  }
  await touch("touchEnd");
  await frames();
}
const texts = (): (string | undefined)[] => doc.getPageSnapshot("1").map(({ text }) => text);

describe("the text of a PDF page", () => {
  it("scrolls under a finger by default, and nothing is marked", async () => {
    await mount();
    await swipe(before(3), before(3, -110));
    expect(host.scrollTop).toBeGreaterThan(50);
    expect(texts()).toEqual([]);
  });

  it("is marked and erased by a finger with textTouch, and does not scroll", async () => {
    await mount(true);
    await swipe(before(0), before(10));
    expect(texts()).toEqual(["Hello text"]);
    // up from the line, on no text: the nearest is meant
    doc.setTool("text-erase");
    await swipe(before(7), before(9, -80));
    expect(texts()).toEqual(["Hello"]);
    expect(host.scrollTop).toBe(0);
    expect(getSelection()!.isCollapsed).toBe(true);
  });

  it("is let go when a second finger comes down", async () => {
    await mount(true);
    const [a, b] = [before(0), before(10)];
    await touch("touchStart", a);
    for (const t of [0.2, 0.5, 1]) await touch("touchMove", between(a, b, t));
    await frames();
    expect(doc.getEphemeralSnapshot("1")).toMatchObject([{ kind: "text-selection", shapes: [{ text: "Hello text" }] }]);
    const second = { x: a.x + 40, y: a.y + 60 };
    await touch("touchStart", b, second);
    await frames();
    expect(doc.getEphemeralSnapshot("1")).toEqual([]);
    expect(getSelection()!.isCollapsed).toBe(true);
    await touch("touchMove", before(4), { ...second, y: second.y + 20 });
    await touch("touchEnd");
    await frames();
    expect(texts()).toEqual([]);
  });

  it("is marked by a pen, with and without textTouch", async () => {
    for (const textTouch of [undefined, true]) {
      await mount(textTouch);
      const [a, b] = [before(6), before(16)];
      const pen = (type: "mousePressed" | "mouseMoved" | "mouseReleased", { x, y }: Pt) =>
        session.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, pointerType: "pen" });
      await pen("mousePressed", a);
      for (let i = 1; i <= 8; i++) await pen("mouseMoved", between(a, b, i / 8));
      await pen("mouseReleased", b);
      await frames();
      expect(texts()).toEqual(["text layer"]);
      root.unmount();
      root = createRoot(host);
    }
  });
});
