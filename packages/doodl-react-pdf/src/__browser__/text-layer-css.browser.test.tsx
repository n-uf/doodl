/**
 * The size and the place of a span in the text layers of the two supported pairs, `react-pdf` 10 with `pdfjs-dist`
 * 5.4.296 and `react-pdf` 11 with 6.5.438. Only the second pair is installed here, so the layers are written by hand
 * as each pdf.js writes them; the stylesheets are the real ones (react-pdf's `TextLayer.css` is the same file in
 * 10.5.0 and 11.1.0). With 5.4.296 every word was 16 px high, whatever its size, and highlights landed beside it.
 */

import "react-pdf/dist/Page/TextLayer.css";
import "../styles/text-layer.css";
import { afterEach, describe, expect, it } from "vitest";

/** The width and the height of the page, in PDF units. */
const PAGE = { width: 400, height: 300 };
const SCALE = 1.5;
const WORDS = "Tenancy agreement";
/** Where the words are, in PDF units. */
const PLACE = { left: 40, top: 60, size: 24, width: 200 };

type PdfJs = "5.4.296" | "6.5.438";

let host: HTMLDivElement | null = null;

afterEach(() => {
  host?.remove();
  host = null;
});

/** By how much pdf.js stretches the words, so that they are as wide as on the page. */
function stretchOf(): number {
  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.font = `${PLACE.size * SCALE}px sans-serif`;
  return (PLACE.width * SCALE) / ctx.measureText(WORDS).width;
}

/** `TextLayer#appendText` and `#layout` of the two versions. */
function writeSpan(pdfjs: PdfJs, tagged: boolean): HTMLSpanElement {
  const span = document.createElement("span");
  const { style } = span;
  if (tagged) {
    style.left = `calc(var(--total-scale-factor) * ${PLACE.left}px)`;
    style.top = `calc(var(--total-scale-factor) * ${PLACE.top}px)`;
  } else {
    style.left = `${((100 * PLACE.left) / PAGE.width).toFixed(2)}%`;
    style.top = `${((100 * PLACE.top) / PAGE.height).toFixed(2)}%`;
  }
  style.fontFamily = "sans-serif";
  if (pdfjs === "5.4.296") {
    style.fontSize = `calc(var(--total-scale-factor) * ${PLACE.size.toFixed(2)}px)`;
    style.transform = `scaleX(${stretchOf()})`;
  } else {
    style.setProperty("--font-height", `${PLACE.size.toFixed(2)}px`);
    style.setProperty("--scale-x", String(stretchOf()));
  }
  span.setAttribute("role", "presentation");
  span.textContent = WORDS;
  return span;
}

/** A doodl page with one span in its text layer. The page around it is what react-pdf's `Page` renders. */
function mountLayer(pdfjs: PdfJs, tagged: boolean): { layer: HTMLElement; span: HTMLElement } {
  host = document.createElement("div");
  host.setAttribute("data-doodl-page", "");
  host.style.cssText = `position: relative; font-size: 16px; width: ${PAGE.width * SCALE}px; height: ${PAGE.height * SCALE}px`;
  host.style.setProperty("--scale-factor", "1");
  host.style.setProperty("--user-unit", String(SCALE));
  host.style.setProperty("--total-scale-factor", "calc(var(--scale-factor) * var(--user-unit))");
  const layer = document.createElement("div");
  layer.className = "textLayer";
  const span = writeSpan(pdfjs, tagged);
  if (tagged) {
    const mark = document.createElement("span");
    mark.className = "markedContent";
    mark.append(span);
    layer.append(mark);
  } else layer.append(span);
  host.append(layer);
  document.body.append(host);
  return { layer, span };
}

describe.each<PdfJs>(["5.4.296", "6.5.438"])("text layer as pdfjs-dist %s writes it", (pdfjs) => {
  it.each([
    ["a span of the layer", false],
    ["a span in marked content (a tagged PDF)", true],
  ])("%s has the size of the words, and their place", (_, tagged) => {
    const { layer, span } = mountLayer(pdfjs, tagged);
    expect(span.closest(".markedContent") !== null).toBe(tagged);

    // the layer really has react-pdf's rules: without a size of its own a span has a font height of 0
    const bare = layer.appendChild(document.createElement("span"));
    expect(getComputedStyle(bare).getPropertyValue("--font-height").trim()).toBe("0");
    bare.remove();

    // 24 PDF units at a zoom of 1.5: 36 px, and not 0 or the page's 16
    expect(parseFloat(getComputedStyle(span).fontSize)).toBeCloseTo(PLACE.size * SCALE, 1);

    const page = host!.getBoundingClientRect();
    const box = span.getBoundingClientRect();
    expect(Math.abs(box.left - page.left - PLACE.left * SCALE)).toBeLessThan(0.5);
    expect(Math.abs(box.top - page.top - PLACE.top * SCALE)).toBeLessThan(0.5);
    expect(Math.abs(box.width - PLACE.width * SCALE)).toBeLessThan(2);
    // (`line-height: 1` on the layer; the box of an absolute span is its line)
    expect(Math.abs(box.height - PLACE.size * SCALE)).toBeLessThan(1);
  });

  it("the words follow the zoom", () => {
    const { span } = mountLayer(pdfjs, false);
    const before = span.getBoundingClientRect();
    host!.style.setProperty("--user-unit", String(SCALE * 2));
    host!.style.width = `${PAGE.width * SCALE * 2}px`;
    host!.style.height = `${PAGE.height * SCALE * 2}px`;
    const after = span.getBoundingClientRect();
    expect(parseFloat(getComputedStyle(span).fontSize)).toBeCloseTo(PLACE.size * SCALE * 2, 1);
    expect(after.width / before.width).toBeCloseTo(2, 1);
    expect(after.height / before.height).toBeCloseTo(2, 1);
  });
});
