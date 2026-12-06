// @vitest-environment jsdom
/**
 * Two merges on the selection path, two options: `selectionOptions.mergeHighlights` joins only the rects of the
 * selection being made (one per row: the preview's and the captured part's); the engine's `mergeHighlights` alone
 * decides whether a new highlight takes in the highlights it touches (the page view's commit). A host that keeps every
 * mark apart passes `mergeHighlights: false` with `selectionOptions: { mergeHighlights: true }`: a fresh highlight is one
 * box per line, and no other mark changes. Without `selectionOptions` every page behaves as before.
 *
 * jsdom has no layout: each text node is a span at a known place, and a range reports one rect per span it covers (as a
 * PDF.js text layer does), CHAR_W px per character.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAnnotationDocument } from "../../document/annotation-document";
import { createPageView, type PageViewOptions } from "../../page-view";
import type { TextHighlightShape } from "../../shapes/text-highlight/types";
import { installCanvasStubs } from "../../__tests__/doodl-harness";

const CHAR_W = 8;
const LINE_H = 20;

const rect = (left: number, top: number, width: number, height: number): DOMRect =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

const layout = new Map<Node, { left: number; top: number }>();
const originalGetClientRects = Range.prototype.getClientRects;
const frames: FrameRequestCallback[] = [];

beforeEach(() => {
  installCanvasStubs();
  vi.stubGlobal(
    "Path2D",
    class {
      constructor() {
        return new Proxy(this, { get: (t, p) => (p in t ? Reflect.get(t, p) : () => undefined) });
      }
    }
  );
  frames.length = 0;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
  Range.prototype.getClientRects = function (this: Range) {
    const out: DOMRect[] = [];
    for (const [node, at] of layout) {
      if (!this.intersectsNode(node)) continue;
      const from = node === this.startContainer ? this.startOffset : 0;
      const to = node === this.endContainer ? this.endOffset : (node.textContent ?? "").length;
      if (to > from) out.push(rect(at.left + from * CHAR_W, at.top, (to - from) * CHAR_W, LINE_H));
    }
    return out as unknown as DOMRectList;
  };
});

afterEach(() => {
  Range.prototype.getClientRects = originalGetClientRects;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  layout.clear();
  window.getSelection()?.removeAllRanges();
  document.body.innerHTML = "";
});

const STYLE = { fill: "#FFEB3B", fillOpacity: 0.4, stroke: "none", strokeWidth: 0, blendMode: "multiply" };
/** "Developer", another annotation's mark, 2 px after "software platform" on line 1: touching */
const DEV_RECT = { x: 10 + 17 * CHAR_W + 2, y: 10, width: 9 * CHAR_W, height: LINE_H };
const dev = (): TextHighlightShape => ({ id: "dev", type: "text-highlight", rects: [{ ...DEV_RECT }], text: "Developer", style: STYLE }) as TextHighlightShape;

const LINE_1 = [
  { text: "software ", left: 10, top: 10 },
  { text: "platform", left: 10 + 9 * CHAR_W, top: 10 },
];
const LINE_2 = [
  { text: "custom ", left: 10, top: 40 },
  { text: "build", left: 10 + 7 * CHAR_W, top: 40 },
];
const APART: Partial<PageViewOptions> = { mergeHighlights: false, selectionOptions: { mergeHighlights: true } };

/** A page of these spans with `marks` on it, the text tool dragged over every span; the page's highlights after */
function drag(spans: { text: string; left: number; top: number }[], marks: TextHighlightShape[], options: Partial<PageViewOptions>) {
  const doc = createAnnotationDocument();
  doc.setTool("text-highlight");
  const layer = document.createElement("div");
  const nodes = spans.map((s) => {
    const node = document.createTextNode(s.text);
    const span = document.createElement("span");
    span.appendChild(node);
    layer.appendChild(span);
    layout.set(node, { left: s.left, top: s.top });
    return node;
  });
  layer.getBoundingClientRect = () => rect(0, 0, 600, 100);
  const canvas = document.createElement("canvas");
  canvas.width = 600;
  canvas.height = 100;
  document.body.append(canvas, layer);
  doc.setPageShapes("p1", marks);
  const view = createPageView(doc, "p1", canvas, { textLayer: layer, ...options });
  nodes[0]!.parentElement!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, clientY: spans[0]!.top + 5 }));
  const r = document.createRange();
  r.setStart(nodes[0]!, 0);
  r.setEnd(nodes.at(-1)!, nodes.at(-1)!.length);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(r);
  document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientY: spans.at(-1)!.top + 5 }));
  for (const cb of frames.splice(0)) cb(0);
  const shapes = doc.getPageShapes("p1") as unknown as TextHighlightShape[];
  view.destroy();
  layout.clear();
  document.body.innerHTML = "";
  return { shapes, made: shapes.find((s) => s.id !== "dev") };
}

describe("the selection path keeps marks apart and joins a selection's own spans", () => {
  it("a selection touching another mark leaves its boxes and term; the new term is only what was selected", () => {
    const { shapes, made } = drag(LINE_1, [dev()], APART);
    const old = shapes.find((s) => s.id === "dev");
    expect([old?.rects, old?.text], "keeps apart: the touching mark's own boxes and term").toEqual([[DEV_RECT], "Developer"]);
    expect(made?.text, "keeps apart: the new term is only what was selected").toBe("software platform");
  });

  it("a fresh selection of several spans stores one box per line", () => {
    const { made } = drag([...LINE_1, ...LINE_2], [], APART);
    expect(made?.rects.map((r) => [r.x, r.y, r.width]), "joins spans: stored, one box per line").toEqual([
      [10, 10, 17 * CHAR_W],
      [10, 40, 12 * CHAR_W],
    ]);
  });

  it("without selectionOptions nothing changes: marks apart leaves the spans as boxes", () => {
    const apart = drag(LINE_1, [dev()], { mergeHighlights: false });
    expect([apart.shapes.length, apart.made?.rects.length], "as before: two marks, one box per span").toEqual([2, 2]);
  });

  it("without selectionOptions nothing changes: the defaults take the touching mark in", () => {
    const defaults = drag(LINE_1, [dev()], {});
    expect(defaults.shapes.map((s) => [s.id === "dev", s.rects.length]), "as before: the touching mark taken into one new highlight").toEqual([[false, 1]]);
  });
});
