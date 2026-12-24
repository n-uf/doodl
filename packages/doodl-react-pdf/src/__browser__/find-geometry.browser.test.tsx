/**
 * The rect of a find match on a real pdf.js text layer (real Chromium), whose
 * spans are stretched with `scaleX`.
 *
 * `findTextInLayer` measures each matched character with a Range and builds
 * the rect from those glyph boxes. Under `scaleX` the old code sliced the span's
 * box by character count, which drifts off the glyphs of a proportional font; a
 * Range on a sub-range of a transformed span was thought unreliable. This checks
 * the answer against something that does not use a Range: the advance of the
 * text before and inside the match, measured on a canvas in the span's own font
 * and multiplied by the span's `scaleX`.
 *
 * Fixed values would hang on the machine's fallback font, so the expected edges
 * are computed in the page; the tolerance is 1.5 px (sub-pixel text layout).
 */

import { createTextLayerIndex, findTextInLayer } from "@n-uf/doodl/text-layer";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { Document, pdfjs } from "react-pdf";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { PdfAnnotationPage } from "../components/pdf-annotation-page";
import { makePdf, pageText, until } from "./pdf-fixture";

const SCALE = 1.5;
const TOLERANCE = 1.5;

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

async function mountTextLayer(): Promise<{ layer: HTMLElement; span: HTMLElement }> {
  host = document.createElement("div");
  host.style.cssText = "margin:20px 0 0 40px";
  document.body.appendChild(host);
  root = createRoot(host);
  const file = { data: makePdf() };
  flushSync(() =>
    root!.render(
      <Document file={file}>
        <PdfAnnotationPage pageNumber={1} scale={SCALE} />
      </Document>,
    ),
  );
  const layer = await until(() => host!.querySelector<HTMLElement>(".textLayer"));
  const span = await until(() => layer.querySelector<HTMLElement>("span:not(.markedContent)"));
  // let pdf.js finish placing and stretching the spans
  await new Promise((resolve) => setTimeout(resolve, 300));
  return { layer, span };
}

/** The span's horizontal stretch, from its computed transform. */
const scaleXOf = (span: HTMLElement): number => new DOMMatrix(getComputedStyle(span).transform).a;

/** Advance of `text` in the span's font, at the span's unstretched size. */
function advance(span: HTMLElement, text: string): number {
  const cs = getComputedStyle(span);
  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  return ctx.measureText(text).width;
}

describe("find match rect under a pdf.js scaleX text layer", () => {
  it("covers the matched glyphs, not a character-count slice of the stretched span", async () => {
    const { layer, span } = await mountTextLayer();
    expect(span.textContent).toBe(pageText(1));

    // A host's own stretch, on top of pdf.js's, so the case does not depend on
    // how close the machine's fallback font is to Helvetica. The transform
    // origin stays the left edge, as pdf.js sets it.
    const pdfjsScaleX = scaleXOf(span);
    span.style.transform = `scaleX(${pdfjsScaleX * 1.3})`;
    const scaleX = scaleXOf(span);
    expect(Math.abs(scaleX - 1)).toBeGreaterThan(0.05);

    const query = "text";
    const full = span.textContent!;
    const start = full.indexOf(query);
    const [match] = findTextInLayer(createTextLayerIndex(layer, { scale: SCALE }), query);
    expect(match).toBeDefined();
    expect(match!.rects).toHaveLength(1);
    const bounds = match!.rects[0]!;

    // Where the glyphs are: the span's left edge plus the stretched advances
    const layerRect = layer.getBoundingClientRect();
    const spanRect = span.getBoundingClientRect();
    const expectedLeft = spanRect.left + advance(span, full.slice(0, start)) * scaleX;
    const expectedRight = expectedLeft + advance(span, query) * scaleX;

    const left = layerRect.left + bounds.x * SCALE;
    const right = left + bounds.width * SCALE;
    expect(Math.abs(left - expectedLeft)).toBeLessThanOrEqual(TOLERANCE);
    expect(Math.abs(right - expectedRight)).toBeLessThanOrEqual(TOLERANCE);

    // It sits on the span's line. The glyph box is taller than the span's line
    // box (line-height 1), so compare the middle of the two, not the edges.
    const top = layerRect.top + bounds.y * SCALE;
    const height = bounds.height * SCALE;
    expect(Math.abs(top + height / 2 - (spanRect.top + spanRect.height / 2))).toBeLessThanOrEqual(
      TOLERANCE,
    );
    expect(height).toBeGreaterThanOrEqual(spanRect.height - TOLERANCE);
    expect(height).toBeLessThanOrEqual(spanRect.height * 1.5);
  });
});
