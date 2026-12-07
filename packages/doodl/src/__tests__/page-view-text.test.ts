// @vitest-environment jsdom
/**
 * Engine stage 4: the text side of a page view.
 *
 * - Text is read from the text layer when a mark commits (a draw, a move or a resize),
 *   never on each pointer move, with the union rule: a non-empty text the host gave
 *   is kept, an empty or missing one is read from the layer. An unrendered layer never
 *   wipes stored text.
 * - The inline text tool: a hook (`getText`) supplies the text of a new text mark, and
 *   the style is the document's text style.
 * - The text-highlight tools commit through the view (`applyTextSelection`) as one
 *   undoable transaction, merged with the highlights they overlap, or erasing from
 *   them. Develop's text rules for a merge and an erase stay as they are; the ruled
 *   ones (section 4, package B) are engine stage 7.
 */

import { describe, expect, it, vi } from "vitest";
import type { TextHighlightShape } from "../shapes/text-highlight";
import type { TextShape } from "../shapes/text/types";
import type { DrawShape } from "../types";
import { mountTextLayer } from "./facade-parity/harness";
import { click, drag, mountView, rect, useViewRig } from "./page-view-harness";

useViewRig();

const LAYER_TEXT = "hello brave new world";
const textOf = (s: DrawShape | undefined): unknown => (s as unknown as { text?: string }).text;

describe("text read when a mark commits, with the union rule", () => {
  it("a mark drawn over text carries the text under it", () => {
    const { doc, canvas } = mountView({
      doc: { tool: "rect" },
      view: { textLayer: mountTextLayer(LAYER_TEXT) },
      size: { width: 400, height: 300 },
    });
    drag(canvas, [0, 0], [60, 20]);
    expect(textOf(doc.getPageShapes("p")[0])).toBe("hello");
  });

  it("a mark drawn over a blank zone carries an empty text", () => {
    const { doc, canvas } = mountView({
      doc: { tool: "rect" },
      view: { textLayer: mountTextLayer(LAYER_TEXT) },
      size: { width: 400, height: 300 },
    });
    drag(canvas, [0, 100], [60, 140]);
    expect(textOf(doc.getPageShapes("p")[0])).toBe("");
  });

  it("a move or a resize reads the text again, only when the geometry changed", () => {
    const { doc, canvas } = mountView({
      view: { textLayer: mountTextLayer(LAYER_TEXT) },
      size: { width: 400, height: 300 },
    });
    doc.setPageShapes("p", [rect("a", 0, 0, 60, 20, { text: "stale" })]);
    doc.select(["a"]);
    // a click that moves nothing leaves the text alone
    click(canvas, 20, 10);
    expect(textOf(doc.getPageShapes("p")[0])).toBe("stale");
    // a move to the right reads "brave"
    drag(canvas, [20, 10], [80, 10]);
    expect(doc.getPageShapes("p")[0]).toMatchObject({ x: 60 });
    expect(textOf(doc.getPageShapes("p")[0])).toBe("brave");
  });

  it("is never wiped to an empty string by a text layer with nothing rendered", () => {
    const layer = document.createElement("div");
    document.body.appendChild(layer);
    const { doc, canvas } = mountView({ view: { textLayer: layer } });
    doc.setPageShapes("p", [rect("a", 10, 10, 30, 30, { text: "Total due" })]);
    doc.select(["a"]);
    drag(canvas, [20, 20], [40, 30]);
    expect(textOf(doc.getPageShapes("p")[0])).toBe("Total due");
  });

  it("with no text layer nothing is read: a mark keeps the text it has", () => {
    const { doc, canvas } = mountView();
    doc.setPageShapes("p", [rect("a", 10, 10, 30, 30, { text: "mine" })]);
    doc.select(["a"]);
    drag(canvas, [20, 20], [40, 30]);
    expect(textOf(doc.getPageShapes("p")[0])).toBe("mine");
  });

  describe("readShapeText (what the facade's addShape reads through at the swap)", () => {
    const wide = (id: string, extra: Record<string, unknown> = {}): DrawShape =>
      ({ id, type: "rect", x: 0, y: 0, width: 400, height: 20, style: {}, ...extra }) as DrawShape;

    it("a non-empty text from the host is kept, even over a blank zone", () => {
      const { view } = mountView({ view: { textLayer: mountTextLayer(LAYER_TEXT) } });
      expect(textOf(view.readShapeText(wide("a", { text: "mine" })))).toBe("mine");
      const blank = { ...wide("b", { text: "mine" }), y: 100, width: 100 } as DrawShape;
      expect(textOf(view.readShapeText(blank))).toBe("mine");
    });

    it("an empty or missing text is read from the layer", () => {
      const { view } = mountView({ view: { textLayer: mountTextLayer(LAYER_TEXT) } });
      expect(textOf(view.readShapeText(wide("e", { text: "" })))).toBe(LAYER_TEXT);
      expect(textOf(view.readShapeText(wide("n")))).toBe(LAYER_TEXT);
    });

    it("with no layer the shape comes back as it is", () => {
      const { view } = mountView();
      const shape = wide("a");
      expect(view.readShapeText(shape)).toBe(shape);
    });

    it("a mark that never takes text (a highlight, a region) is left alone", () => {
      const { view } = mountView({ view: { textLayer: mountTextLayer(LAYER_TEXT) } });
      const region = {
        id: "g",
        type: "region",
        rects: [{ x: 0, y: 0, width: 50, height: 20 }],
        text: "host",
        style: {},
      } as unknown as DrawShape;
      expect(textOf(view.readShapeText(region))).toBe("host");
    });

    it("given a `before` of the same geometry, the shape is left alone (text did not need re-reading)", () => {
      const { view } = mountView({ view: { textLayer: mountTextLayer(LAYER_TEXT) } });
      const before = wide("a", { text: "x" });
      const after = { ...before, text: "y" } as DrawShape;
      expect(view.readShapeText(after, before)).toBe(after);
    });
  });
});

describe("the inline text tool hooks", () => {
  it("the hook supplies the text of the new mark, at the press, in the document's text style", () => {
    const asked: Array<{ x: number; y: number }> = [];
    const { doc, canvas } = mountView({
      doc: { tool: "text", textStyle: { fontSize: 30, fontWeight: "bold" } },
      view: {
        getText: (p) => {
          asked.push(p);
          return "typed";
        },
      },
    });
    click(canvas, 40, 30);
    expect(asked).toEqual([{ x: 40, y: 30 }]);
    const mark = doc.getPageShapes("p")[0] as unknown as TextShape;
    expect(mark).toMatchObject({ type: "text", text: "typed", x: 40, y: 30, fontSize: 30, fontWeight: "bold" });
    expect(doc.getSelection().ids).toEqual([mark.id]);
    expect(doc.undoCount).toBe(1);
  });

  it("the style follows the document's text style as it changes", () => {
    const { doc, canvas } = mountView({ doc: { tool: "text" }, view: { getText: () => "t" } });
    doc.setTextStyle({ fontSize: 44 });
    click(canvas, 10, 10);
    expect((doc.getPageShapes("p")[0] as unknown as TextShape).fontSize).toBe(44);
  });

  it("no text from the hook (null or empty) places nothing and records nothing", () => {
    const { doc, canvas } = mountView({ doc: { tool: "text" }, view: { getText: () => null } });
    click(canvas, 40, 30);
    expect(doc.getPageShapes("p")).toHaveLength(0);
    expect(doc.canUndo()).toBe(false);
    expect(doc.gesture).toBeNull();
  });

  it("without a hook the browser's prompt is asked", () => {
    const prompt = vi.fn(() => "from prompt");
    vi.stubGlobal("prompt", prompt);
    const { doc, canvas } = mountView({ doc: { tool: "text" } });
    click(canvas, 40, 30);
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(textOf(doc.getPageShapes("p")[0])).toBe("from prompt");
  });

  it("a text mark is clamped to the page by the bounds policy", () => {
    const { doc, canvas } = mountView({ doc: { tool: "text" }, view: { getText: () => "x" } });
    click(canvas, 199, 99);
    const mark = doc.getPageShapes("p")[0] as unknown as TextShape;
    expect(mark.x).toBeLessThanOrEqual(200);
  });
});

function highlight(id: string, x: number, width: number, text: string): DrawShape {
  return {
    id,
    type: "text-highlight",
    rects: [{ x, y: 0, width, height: 20 }],
    text,
    style: { fill: "#ff0", fillOpacity: 0.4, stroke: "none", strokeWidth: 0 },
  } as unknown as DrawShape;
}

const highlights = (doc: ReturnType<typeof mountView>["doc"]): TextHighlightShape[] =>
  [...doc.getPageShapes("p")] as unknown as TextHighlightShape[];

describe("the text-highlight tools commit through the view", () => {
  it("a highlight is one undoable transaction", () => {
    const { doc, view } = mountView({ doc: { tool: "text-highlight" } });
    view.applyTextSelection([{ x: 0, y: 0, width: 50, height: 20 }], "hello");
    expect(highlights(doc)).toHaveLength(1);
    expect(highlights(doc)[0]).toMatchObject({ type: "text-highlight", text: "hello" });
    expect(doc.undoCount).toBe(1);
    doc.undo();
    expect(highlights(doc)).toHaveLength(0);
  });

  it("a highlight that overlaps another merges with it, in one step", () => {
    const { doc, view } = mountView({ doc: { tool: "text-highlight" } });
    doc.setPageShapes("p", [highlight("h1", 0, 50, "hello")]);
    view.applyTextSelection([{ x: 40, y: 0, width: 60, height: 20 }], "o brave");
    expect(highlights(doc)).toHaveLength(1);
    expect(highlights(doc)[0]!.rects.length).toBeGreaterThan(0);
    expect(doc.undoCount).toBe(1);
    doc.undo();
    expect(highlights(doc).map((h) => h.id)).toEqual(["h1"]);
  });

  it("with mergeHighlights off a highlight stays a mark of its own", () => {
    const { doc, view } = mountView({
      doc: { tool: "text-highlight" },
      view: { mergeHighlights: false },
    });
    doc.setPageShapes("p", [highlight("h1", 0, 50, "hello")]);
    view.applyTextSelection([{ x: 40, y: 0, width: 60, height: 20 }], "o brave");
    expect(highlights(doc)).toHaveLength(2);
  });

  it("the eraser removes what it covers, in one step, and one undo brings it back", () => {
    const { doc, view } = mountView({
      doc: { tool: "text-unhighlight" },
      view: { textLayer: mountTextLayer(LAYER_TEXT) },
    });
    doc.setPageShapes("p", [highlight("h1", 0, 210, LAYER_TEXT)]);
    view.applyTextSelection([{ x: 0, y: 0, width: 110, height: 20 }], "");
    const left = highlights(doc);
    expect(left).toHaveLength(1);
    expect(left[0]!.rects[0]!.x).toBeGreaterThanOrEqual(100);
    expect(doc.undoCount).toBe(1);
    doc.undo();
    expect(highlights(doc)[0]).toMatchObject({ id: "h1", text: LAYER_TEXT });
  });

  it("an eraser that covers nothing records nothing", () => {
    const { doc, view } = mountView({ doc: { tool: "text-unhighlight" } });
    doc.setPageShapes("p", [highlight("h1", 100, 50, "x")]);
    view.applyTextSelection([{ x: 0, y: 0, width: 20, height: 20 }], "");
    expect(doc.canUndo()).toBe(false);
    view.applyTextSelection([], "");
    expect(doc.canUndo()).toBe(false);
  });

  it("a read-only document applies nothing", () => {
    const { doc, view } = mountView({ doc: { tool: "text-highlight" } });
    doc.setReadOnly(true);
    view.applyTextSelection([{ x: 0, y: 0, width: 50, height: 20 }], "hello");
    expect(highlights(doc)).toHaveLength(0);
  });

  it("the live preview shows while a selection is dragged and clears with null", () => {
    const { doc, view } = mountView({ doc: { tool: "text-highlight" } });
    view.setTextSelectionPreview([{ x: 0, y: 0, width: 50, height: 20 }]);
    view.setTextSelectionPreview(null);
    expect(doc.getPageShapes("p")).toHaveLength(0); // a preview is never a mark
  });
});
