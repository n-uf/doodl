/**
 * The text layer of a tagged PDF is placed like an untagged one. pdf.js puts the
 * spans of a tagged page inside `.markedContent` elements, and react-pdf 11's
 * stylesheet has a more specific rule for those
 * (`.textLayer .markedContent span:not(.markedContent)`) that scales the span by
 * `1 / --min-font-size`. Our stylesheet sets the font size without that factor,
 * so its `transform` has to win there too: with a browser minimum font size of
 * 10 px (pdf.js reads it into `--min-font-size`) a tagged span came out a tenth
 * of its size (12 x 2.4 px instead of 120 x 24).
 */

import React from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { Document, pdfjs } from "react-pdf";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { PdfAnnotationPage } from "../components/pdf-annotation-page";
import { makeTaggedPdf, until } from "./pdf-fixture";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeAll(() => {
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
});

afterEach(() => {
  root?.unmount();
  host?.remove();
  root = host = null;
});

describe("text layer of a tagged PDF", () => {
  it("places a span in marked content like one outside it, with a browser minimum font size", async () => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    const file = { data: makeTaggedPdf() };
    flushSync(() =>
      root!.render(
        <Document file={file}>
          <PdfAnnotationPage pageNumber={1} scale={1} />
        </Document>,
      ),
    );
    const layer = await until(() =>
      host!.querySelector<HTMLElement>(".textLayer"),
    );
    const spanOf = (text: string) =>
      // (the `.markedContent` span around a tagged one has the same text and no box)
      Array.from(
        layer.querySelectorAll<HTMLElement>("span:not(.markedContent)"),
      ).find(
        (span) => span.textContent === text,
      );
    const tagged = await until(() => spanOf("Tagged big"));
    const plain = await until(() => spanOf("Plain big"));
    // the fixture really has the structure the rule is about
    expect(tagged.closest(".markedContent")).not.toBeNull();
    expect(plain.closest(".markedContent")).toBeNull();

    // the page has drawn and the layer has its sizes
    await until(() => host!.querySelector("canvas.react-pdf__Page__canvas"));
    await new Promise((resolve) => setTimeout(resolve, 300));

    // what pdf.js writes on the layer for a browser with a 10 px minimum font size
    layer.style.setProperty("--min-font-size", "10");

    const size = (span: HTMLElement) => {
      const { width, height } = span.getBoundingClientRect();
      return { width, height };
    };
    // 24 pt Helvetica at scale 1: 24 px high, the width of "Tagged big" (about 120 px)
    expect(size(tagged).height).toBeGreaterThan(20);
    expect(size(tagged).height).toBeLessThan(30);
    expect(size(tagged).width).toBeGreaterThan(100);
    expect(getComputedStyle(tagged).fontSize).toBe(
      getComputedStyle(plain).fontSize,
    );
    // no `scale(1 / --min-font-size)` in the transform: it stretches the span by about 1
    const stretch = new DOMMatrix(getComputedStyle(tagged).transform).a;
    expect(stretch).toBeGreaterThan(0.5);
    expect(stretch).toBeLessThan(1.5);
  });
});
