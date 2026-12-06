// @vitest-environment jsdom
/**
 * PageAnnotationController forwards `selectionOptions` to its engine: a host can keep marks apart (`mergeHighlights: false`:
 * a new highlight never takes in the ones it touches) and still have a selection's own span rects joined, one per row
 * (`selectionOptions.mergeHighlights: true`), so a fresh highlight is one rect per line, not one per text span.
 *
 * In the engine `selectionOptions.mergeHighlights` gates only the selection's own rects (the preview's and the captured
 * part's, `SelectionPartContext.merge`); a new highlight merges with existing ones only by the engine's `mergeHighlights`
 * (`PageView`'s commit). These tests pin that on the selection path with the pair a host that keeps marks apart passes,
 * and pin that leaving `selectionOptions` out changes nothing for anyone else.
 *
 * jsdom has no layout: each text node is a span at a known place, and a range reports one rect per span it covers (as a
 * PDF.js text layer does), CHAR_W px per character.
 */

import { createAnnotationDocument, type DrawShape } from "@n-uf/doodl";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { PageAnnotationController } from "../page-annotation-controller";
import type { PageAnnotationControllerOptions } from "../types";

const CHAR_W = 8;
const LINE_H = 20;

const rect = (left: number, top: number, width: number, height: number): DOMRect =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

/** A canvas whose 2D context swallows every call (jsdom has none). */
function fakeCanvas(): HTMLCanvasElement {
  const ctx = new Proxy(
    {},
    {
      get: (_t, prop) =>
        prop === "getTransform" ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : typeof prop === "string" ? () => {} : undefined,
      set: () => true,
    },
  );
  const canvas = document.createElement("canvas");
  canvas.getContext = (() => ctx) as unknown as typeof canvas.getContext;
  return canvas;
}

const frames: FrameRequestCallback[] = [];
const flushFrames = () => {
  for (const cb of frames.splice(0)) cb(0);
};
const originalGetClientRects = Range.prototype.getClientRects;
/** Where each text node (a span) stands */
const layout = new Map<Node, { left: number; top: number }>();

beforeEach(() => {
  frames.length = 0;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal(
    "Path2D",
    class {
      constructor() {
        return new Proxy(this, { get: (t, p) => (p in t ? Reflect.get(t, p) : () => undefined) });
      }
    },
  );
  // A range reports one rect per span it covers, clipped to its offsets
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
  layout.clear();
  window.getSelection()?.removeAllRanges();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Stored = { id: string; rects: { x: number; y: number; width: number; height: number }[]; text?: string };
const STYLE = { fill: "#FFEB3B", fillOpacity: 0.4, stroke: "none", strokeWidth: 0, blendMode: "multiply" };

/** "Developer", another annotation's mark, right after "software platform" on line 1 (2 px off: touching) */
const DEV_RECT = { x: 10 + 17 * CHAR_W + 2, y: 10, width: 9 * CHAR_W, height: LINE_H };
const DEV = { id: "dev", type: "text-highlight", rects: [DEV_RECT], text: "Developer", style: STYLE } as unknown as DrawShape;

/**
 * A page whose text layer is spans at the given places, `marks` stored on it, a controller over it with `options`, and a
 * drag of the text tool from span `from` (offset 0) to span `to` (its end). The page's stored shapes after the drag
 */
function drag(spans: { text: string; left: number; top: number }[], marks: DrawShape[], options: Partial<PageAnnotationControllerOptions>, from = 0, to = spans.length - 1) {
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
  const canvas = fakeCanvas();
  document.body.append(canvas, layer);
  doc.setPageShapes("p1", marks);
  const controller = new PageAnnotationController({ document: doc, pageId: "p1", pageWidth: 600, pageHeight: 100, ...options });
  controller.attach(canvas, layer);
  nodes[from]!.parentElement!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, clientY: spans[from]!.top + 5 }));
  const r = document.createRange();
  r.setStart(nodes[from]!, 0);
  r.setEnd(nodes[to]!, nodes[to]!.length);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(r);
  document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientY: spans[to]!.top + 5 }));
  flushFrames();
  const shapes = JSON.parse(JSON.stringify(doc.getPageShapes("p1"))) as Stored[];
  controller.detach();
  document.body.innerHTML = "";
  layout.clear();
  return { shapes, made: shapes.find((s) => s.id !== "dev") };
}

/** Line 1: "software " and "platform", two spans */
const LINE_1 = [
  { text: "software ", left: 10, top: 10 },
  { text: "platform", left: 10 + 9 * CHAR_W, top: 10 },
];
/** Line 2: "custom " and "build", two spans */
const LINE_2 = [
  { text: "custom ", left: 10, top: 40 },
  { text: "build", left: 10 + 7 * CHAR_W, top: 40 },
];

/** The pair a host that keeps marks apart passes */
const APART = { mergeHighlights: false, selectionOptions: { mergeHighlights: true } } as const;

describe("PageAnnotationController: selectionOptions reach the engine (the selection path)", () => {
  test("marks kept apart: a selection touching another mark leaves its boxes and term; the new term is only what was selected", () => {
    const { shapes, made } = drag(LINE_1, [DEV], APART);
    const dev = shapes.find((s) => s.id === "dev");
    expect([dev?.rects, dev?.text], "the touching mark keeps its own boxes and term").toEqual([[DEV_RECT], "Developer"]);
    expect(made?.text, "the new mark's term is only what was selected").toBe("software platform");
  });

  test("a selection overlapping another mark leaves it too", () => {
    // "platform" is marked already: the new selection covers it
    const older = { id: "dev", type: "text-highlight", rects: [{ x: 10 + 9 * CHAR_W, y: 10, width: 8 * CHAR_W, height: LINE_H }], text: "platform", style: STYLE } as unknown as DrawShape;
    const { shapes, made } = drag(LINE_1, [older], APART);
    expect(shapes.find((s) => s.id === "dev")?.rects, "the overlapped mark keeps its boxes").toEqual([{ x: 10 + 9 * CHAR_W, y: 10, width: 8 * CHAR_W, height: LINE_H }]);
    expect([shapes.length, made?.text], "two marks; the new term is what was selected").toEqual([2, "software platform"]);
  });

  test("a fresh selection of several spans stores one box per line, and a reload draws the same boxes", () => {
    const { made } = drag([...LINE_1, ...LINE_2], [], APART);
    expect(made?.rects.map((r) => [r.x, r.y, r.width]), "stored: one box per line, its spans joined").toEqual([
      [10, 10, 17 * CHAR_W],
      [10, 40, 12 * CHAR_W],
    ]);
    // A reload: a new document and page read the stored shape back
    const doc = createAnnotationDocument();
    doc.setPageShapes("p1", [made as unknown as DrawShape]);
    const controller = new PageAnnotationController({ document: doc, pageId: "p1", pageWidth: 600, pageHeight: 100, ...APART });
    controller.attach(fakeCanvas());
    expect((controller.getShapes() as unknown as Stored[]).map((s) => s.rects), "after the reload: the same boxes").toEqual([made?.rects]);
    controller.detach();
  });

  test("selectionOptions left out, marks kept apart: each span stays a box of its own (as today)", () => {
    const { shapes, made } = drag(LINE_1, [DEV], { mergeHighlights: false });
    expect([shapes.length, made?.rects.length], "two marks; one box per span").toEqual([2, 2]);
  });

  test("selectionOptions left out, the defaults: the touching mark is taken into the new one (as today)", () => {
    const { shapes } = drag(LINE_1, [DEV], {});
    expect(shapes.map((s) => [s.rects.length, s.text]), "one highlight: one box for the line, the terms joined").toEqual([[1, "software platform Developer"]]);
  });
});
