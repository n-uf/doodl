/**
 * Touch drawing on a PDF page (real Chromium, a real PDF, real touch input),
 * in a scrollable box like the studio on a phone: a finger drag with the
 * rectangle, ellipse and freehand tools draws one shape on the page and the box
 * does not scroll; with Select a drag on empty page space scrolls the box and
 * draws or selects nothing; a tap with the Text tool opens the editor.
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
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { PdfAnnotationPage } from "../components/pdf-annotation-page";
import { makePdf, until } from "./pdf-fixture";

registerBuiltinShapes();

const SCALE = 1.5;
/** The visible height of the scrolling box: the two pages (300 px each) are taller */
const BOX = 260;

const nextFrames = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  }
  await new Promise((resolve) => setTimeout(resolve, 60));
};

let shapes: DrawShape[] = [];

function Harness({ file, tool }: { file: { data: Uint8Array }; tool: DrawTool }) {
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
            if (n === 1) setOwn(next.filter((s) => isPersisted(s.behavior)));
          }}
        />
      ))}
    </Document>
  );
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;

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
const editor = (): HTMLElement | null => host?.querySelector<HTMLElement>("[contenteditable]") ?? null;

async function mount(tool: DrawTool): Promise<void> {
  shapes = [];
  host = document.createElement("div");
  host.style.cssText = `position:absolute;left:0;top:0;width:700px;height:${BOX}px;overflow:auto`;
  document.body.appendChild(host);
  root = createRoot(host);
  flushSync(() => root!.render(<Harness file={{ data: makePdf(2) }} tool={tool} />));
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

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

type Cdp = ReturnType<typeof cdp>;
let session: Cdp;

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

const touch = (
  type: "touchStart" | "touchMove" | "touchEnd",
  at?: Pt
): Promise<unknown> =>
  session.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: type === "touchEnd" || !at ? [] : [{ x: at.x, y: at.y, id: 1 }],
  });

async function swipe(a: [number, number], b: [number, number], steps = 10): Promise<void> {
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
  await touch("touchEnd");
  await nextFrames(3);
}

// ---------------------------------------------------------------------------

describe("Touch on a PDF page", () => {
  for (const tool of ["rect", "ellipse", "freehand"] as const) {
    it(`a finger drag with ${tool} draws one shape on the page; the box does not scroll`, async () => {
      await mount(tool);
      expect(layerCanvas(1)!.style.touchAction).toBe("none");
      await swipe([80, 60], [260, 200]);
      expect(shapes).toHaveLength(1);
      expect(shapes[0]!.type).toBe(tool);
      expect(host!.scrollTop).toBe(0);
    });
  }

  it("with Select a finger drag on empty page space scrolls the box and draws or selects nothing", async () => {
    await mount("select");
    expect(layerCanvas(1)!.style.touchAction).toBe("pan-x pan-y pinch-zoom");
    await swipe([380, 230], [380, 30]);
    expect(host!.scrollTop).toBeGreaterThan(60);
    expect(shapes).toHaveLength(0);
  });

  it("a tap with the Text tool opens the editor (and a tap scrolls nothing)", async () => {
    await mount("text");
    await swipe([120, 90], [120, 90], 0);
    await until(() => editor());
    expect(editor()).not.toBeNull();
    expect(host!.scrollTop).toBe(0);
  });
});
