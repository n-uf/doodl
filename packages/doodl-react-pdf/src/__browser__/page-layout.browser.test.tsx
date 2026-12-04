/**
 * `PdfAnnotationPage` on a page with plain CSS only (no Tailwind, no utility
 * classes anywhere): the annotation layer must sit exactly over the PDF page,
 * and the text-layer stylesheet must stay inside the doodl page.
 *
 * Also `usePdfAnnotations().getAllShapesFlat()` is current in the render that
 * follows an update, not one render later.
 */

import { page as browserPage } from "@vitest/browser/context";
import type { DrawShape } from "@n-uf/doodl";
import { createRectShape } from "@n-uf/doodl";
import React from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { Document, pdfjs } from "react-pdf";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { PdfAnnotationPage } from "../components/pdf-annotation-page";
import { usePdfAnnotations } from "../hooks/use-pdf-annotations";

/** A one-page PDF (300x200 pt) with a line of text, built byte-exact. */
function makePdf(): Uint8Array {
  const content = "BT /F1 24 Tf 30 100 Td (Hello text layer) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, i) => {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    body += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(body);
}

async function until<T>(read: () => T | null | undefined | false): Promise<T> {
  const deadline = Date.now() + 15000;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error("timed out waiting");
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let style: HTMLStyleElement | null = null;

beforeAll(() => {
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
});

afterEach(() => {
  root?.unmount();
  host?.remove();
  style?.remove();
  root = host = style = null;
});

function mount(node: React.ReactElement, css = ""): HTMLDivElement {
  style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);
  host = document.createElement("div");
  // plain CSS, in-flow, offset from the corner, and nothing positioned above the page
  host.style.cssText = "margin:37px 0 0 53px";
  document.body.appendChild(host);
  root = createRoot(host);
  flushSync(() => root!.render(node));
  return host;
}

const rect = (el: Element): DOMRect => el.getBoundingClientRect();
const near = (a: number, b: number): void => {
  expect(Math.abs(a - b)).toBeLessThanOrEqual(1);
};

describe("PdfAnnotationPage without Tailwind", () => {
  afterEach(async () => {
    await browserPage.viewport(1000, 900);
  });

  for (const [scale, viewportWidth] of [
    [1, 1440],
    [1.5, 1440],
    [1, 390],
    [1.5, 390],
  ] as const) {
    it(`the annotation canvas sits exactly over the page at scale ${scale}, ${viewportWidth} wide`, async () => {
      await browserPage.viewport(viewportWidth, 900);
      const file = { data: makePdf() };
      const el = mount(
        <Document file={file}>
          <PdfAnnotationPage pageNumber={1} scale={scale} />
        </Document>,
      );
      const pdfCanvas = await until(() =>
        el.querySelector<HTMLCanvasElement>("canvas.react-pdf__Page__canvas"),
      );
      const overlay = await until(() =>
        Array.from(el.querySelectorAll<HTMLCanvasElement>("canvas")).find(
          (c) => !c.classList.contains("react-pdf__Page__canvas"),
        ),
      );
      const page = el.querySelector("[data-doodl-page]")!;
      // let the overlay measure the text layer and settle
      await new Promise((resolve) => setTimeout(resolve, 200));

      near(rect(overlay).left, rect(pdfCanvas).left);
      near(rect(overlay).top, rect(pdfCanvas).top);
      near(rect(overlay).width, rect(pdfCanvas).width);
      near(rect(overlay).height, rect(pdfCanvas).height);
      // and the wrapper is positioned by an inline style, not a class
      expect(getComputedStyle(page).position).toBe("relative");
      expect(rect(overlay).width).toBeGreaterThan(250);
    });
  }

  it("a second, non-doodl .textLayer on the page keeps its own styles", async () => {
    const file = { data: makePdf() };
    const el = mount(
      <>
        <Document file={file}>
          <PdfAnnotationPage pageNumber={1} scale={1} />
        </Document>
        <div className="textLayer" id="other-viewer">
          <span id="other-span">other viewer</span>
        </div>
      </>,
      // the other viewer's own rule: a font size and a visible colour
      `#other-viewer span { font-size: 21px; color: rgb(1, 2, 3); }`,
    );
    const ours = await until(() =>
      el.querySelector<HTMLElement>(
        "[data-doodl-page] .textLayer span:not(.markedContent)",
      ),
    );
    const other = el.querySelector<HTMLElement>("#other-span")!;

    // inside the doodl page the stylesheet applies: the glyphs are invisible
    expect(getComputedStyle(ours).color).toBe("rgba(0, 0, 0, 0)");
    // outside it the stylesheet leaves the other layer's rules alone
    expect(getComputedStyle(other).fontSize).toBe("21px");
    expect(getComputedStyle(other).color).toBe("rgb(1, 2, 3)");
  });
});

describe("usePdfAnnotations", () => {
  it("getAllShapesFlat is current in the same render as the state it reads", async () => {
    const renders: Array<{ flat: number; pages: number; exported: number }> = [];
    let add: (page: number, shapes: DrawShape[]) => void = () => {};

    function Probe(): React.ReactElement {
      const { annotations, setPageAnnotations, getAllShapesFlat, exportAnnotations } =
        usePdfAnnotations();
      add = setPageAnnotations;
      const flat = getAllShapesFlat();
      let pages = 0;
      for (const shapes of annotations.values()) pages += shapes.length;
      renders.push({
        flat: flat.length,
        pages,
        exported: (JSON.parse(exportAnnotations()) as { pages: Array<{ shapes: unknown[] }> })
          .pages.reduce((n, p) => n + p.shapes.length, 0),
      });
      return <span data-testid="n">{flat.length}</span>;
    }

    const el = mount(<Probe />);
    flushSync(() => add(1, [createRectShape(1, 2, 3, 4) as DrawShape]));
    flushSync(() =>
      add(2, [
        createRectShape(5, 6, 7, 8) as DrawShape,
        createRectShape(9, 8, 7, 6) as DrawShape,
      ]),
    );
    expect(el.textContent).toBe("3");
    // every render saw the flat list and the export agree with its own state
    for (const r of renders) {
      expect(r.flat).toBe(r.pages);
      expect(r.exported).toBe(r.pages);
    }
    expect(renders[renders.length - 1]!.flat).toBe(3);
  });

  it("getAllShapesFlat hands out a copy, so a caller cannot change the memo", () => {
    let read: () => DrawShape[] = () => [];
    let add: (page: number, shapes: DrawShape[]) => void = () => {};
    function Probe(): React.ReactElement {
      const hook = usePdfAnnotations();
      read = hook.getAllShapesFlat;
      add = hook.setPageAnnotations;
      return <span />;
    }
    mount(<Probe />);
    flushSync(() =>
      add(1, [
        createRectShape(1, 2, 3, 4) as DrawShape,
        createRectShape(5, 6, 7, 8) as DrawShape,
      ]),
    );
    const first = read();
    first.reverse();
    first.push(createRectShape(0, 0, 1, 1) as DrawShape);
    const second = read();
    expect(second).toHaveLength(2);
    expect((second[0] as unknown as { x: number }).x).toBe(1);
  });
});
