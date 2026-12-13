/**
 * `selectionAdjustingTools` of `PdfAnnotationViewer` (single and scroll view)
 * reaches the annotation layer of every page, in real Chromium with a real PDF:
 * with `[]` a press on the mark just drawn draws a new one instead of resizing
 * it, and a later list is applied in place (the pages are not re-made).
 */

import { userEvent } from "@vitest/browser/context";
import { registerBuiltinShapes, type DrawShape } from "@n-uf/doodl";
import React from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { pdfjs } from "react-pdf";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  PdfAnnotationViewer,
  type PdfAnnotationViewerProps,
} from "../components/pdf-annotation-viewer";
import type { PageAnnotations } from "../types";
import { makePdf, until } from "./pdf-fixture";

registerBuiltinShapes();

const nextFrames = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  }
  await new Promise((resolve) => setTimeout(resolve, 30));
};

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

const layerCanvas = (n: number): HTMLCanvasElement | null => {
  const page = host?.querySelectorAll<HTMLElement>("[data-doodl-page]")[n - 1];
  return (
    page?.querySelector<HTMLCanvasElement>(
      "canvas:not(.react-pdf__Page__canvas)",
    ) ?? null
  );
};

async function drag(
  n: number,
  from: { x: number; y: number },
  to: { x: number; y: number },
): Promise<void> {
  const canvas = layerCanvas(n)!;
  await userEvent.dragAndDrop(canvas, canvas, {
    sourcePosition: from,
    targetPosition: to,
  } as Parameters<typeof userEvent.dragAndDrop>[2]);
  await nextFrames();
}

const widthOf = (shape: DrawShape | undefined): number =>
  (shape as unknown as { width: number }).width;

describe.each(["single", "scroll"] as const)(
  "PdfAnnotationViewer selectionAdjustingTools (%s view)",
  (viewMode) => {
    it("[] makes a press on the selected mark draw; a later list makes it adjust, in place", async () => {
      const file = new File([makePdf(2) as BlobPart], "good.pdf", {
        type: "application/pdf",
      });
      const log: Array<{ page: number; shapes: DrawShape[] }> = [];
      // A host that keeps the marks (the viewer reports changes in controlled mode)
      function Host(props: Partial<PdfAnnotationViewerProps>): React.ReactElement {
        const [annotations, setAnnotations] = React.useState<PageAnnotations>(
          new Map(),
        );
        return (
          <PdfAnnotationViewer
            source={file}
            scale={1}
            viewMode={viewMode}
            tool="rect"
            annotations={annotations}
            onAnnotationsChange={(page, shapes) => {
              log.push({ page, shapes });
              setAnnotations((prev) => new Map(prev).set(page, shapes));
            }}
            {...props}
          />
        );
      }
      const render = (props: Partial<PdfAnnotationViewerProps>): void => {
        flushSync(() => root!.render(<Host {...props} />));
      };
      host = document.createElement("div");
      host.style.cssText = "margin:20px 0 0 30px";
      document.body.appendChild(host);
      root = createRoot(host);
      render({ selectionAdjustingTools: [] });
      await until(
        () =>
          layerCanvas(1) &&
          host!.querySelector("[data-doodl-page] .textLayer span"),
      );
      // the layer measures the text layer and settles
      await nextFrames(6);

      await drag(1, { x: 20, y: 20 }, { x: 100, y: 80 });
      expect(log.at(-1)!.shapes).toHaveLength(1);

      // With the default list this press would resize the mark
      await drag(1, { x: 100, y: 80 }, { x: 150, y: 130 });
      expect(log.at(-1)!.shapes).toHaveLength(2);

      // The second mark is selected now: its corner, with Rect adjusting
      const second = widthOf(log.at(-1)!.shapes[1]);
      const canvas = layerCanvas(1);
      render({ selectionAdjustingTools: ["rect"] });
      await nextFrames(4);
      // The page's layer stayed (no new canvas)
      expect(layerCanvas(1)).toBe(canvas);
      await drag(1, { x: 150, y: 130 }, { x: 200, y: 170 });
      const after = log.at(-1)!.shapes;
      expect(after).toHaveLength(2);
      expect(widthOf(after[1])).toBeGreaterThan(second);
    });
  },
);
