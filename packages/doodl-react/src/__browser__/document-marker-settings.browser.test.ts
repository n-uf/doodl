/**
 * A document's own marker fields (`AnnotationDocument.setMarkerSettings`, the `markerSettings`
 * option) are painted by its page views, as the page-wide `setMarkerSettings` is: the same
 * pixels for the same look, and a change repaints what the glow reaches, also when the view
 * paints only what changed. (Real Chromium: only a real canvas has real pixels.)
 */

import { registerBuiltinShapes, resetMarkerSettings, setMarkerSettings, type DrawShape } from "@n-uf/doodl";
import { afterEach, describe, expect, it } from "vitest";
import { createAnnotationDocument, createPageView, type AnnotationDocument, type PageView } from "./multipage/core-internal";

registerBuiltinShapes();

const W = 400;
const H = 300;
const GLOW = { glowExpand: 40, glowOpacity: 0.9, waveAmplitude: 4 };

const mark = {
  id: "m",
  type: "text-highlight",
  rects: [{ x: 120, y: 120, width: 120, height: 24 }],
  text: "marked",
  style: { fill: "#fc0", fillOpacity: 0.6 },
} as unknown as DrawShape;
/** Far from the mark: a change of it repaints only its own region */
const other = { id: "o", type: "rect", x: 20, y: 250, width: 30, height: 20, style: { fill: "#c00" } } as DrawShape;

const frames = async (n = 4): Promise<void> => {
  for (let i = 0; i < n; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
};

let open: { view: PageView; canvas: HTMLCanvasElement }[] = [];
afterEach(() => {
  for (const { view, canvas } of open) {
    view.destroy();
    canvas.remove();
  }
  open = [];
  resetMarkerSettings();
});

/** A document with the mark and the other shape, on a canvas of its own */
function show(doc: AnnotationDocument, useDirtyRects = true): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  canvas.style.cssText = `width:${W}px;height:${H}px`;
  document.body.append(canvas);
  const view = createPageView(doc, "p", canvas, { performanceConfig: { useDirtyRects } });
  view.setDimensions(W, H);
  open.push({ view, canvas });
  doc.transact("Load", (tx) => [mark, other].forEach((s) => tx.add("p", s)), { history: false });
  return canvas;
}

const pixels = (canvas: HTMLCanvasElement): number[] =>
  Array.from(canvas.getContext("2d")!.getImageData(0, 0, W, H).data);
const differ = (a: number[], b: number[]): number => a.filter((v, i) => v !== b[i]).length;

describe("a document's own marker fields", () => {
  it("paint as the same page-wide settings do, and not as the default", async () => {
    const own = show(createAnnotationDocument({ markerSettings: GLOW }));
    const plain = show(createAnnotationDocument());
    await frames();
    const [withOwn, withDefault] = [pixels(own), pixels(plain)];
    expect(differ(withOwn, withDefault), "the own fields show").toBeGreaterThan(500);

    setMarkerSettings(GLOW);
    for (const { view } of open) view.render();
    await frames();
    expect(differ(pixels(plain), withOwn), "page-wide, the same look").toBe(0);
  });

  it("set later, repaint all they reach, also when only changes are painted", async () => {
    const docs = [createAnnotationDocument(), createAnnotationDocument()];
    const [regions, whole] = [show(docs[0]!, true), show(docs[1]!, false)];
    await frames();
    const before = pixels(regions);
    for (const doc of docs) doc.setMarkerSettings(GLOW);
    await frames();
    expect(differ(pixels(regions), before), "the new look shows").toBeGreaterThan(500);
    expect(differ(pixels(regions), pixels(whole))).toBe(0);

    // a later change far from the mark, and the own fields cleared again
    for (const doc of docs) doc.transact("Move", (tx) => tx.update({ ...other, x: 30 } as never, "p"));
    await frames();
    expect(differ(pixels(regions), pixels(whole))).toBe(0);
    for (const doc of docs) doc.setMarkerSettings(null);
    await frames();
    expect(differ(pixels(regions), pixels(whole))).toBe(0);
    for (const doc of docs) doc.transact("Back", (tx) => tx.update(other as never, "p"));
    await frames();
    expect(differ(pixels(regions), before), "back to the default").toBe(0);
  });
});
