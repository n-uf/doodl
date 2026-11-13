// @vitest-environment jsdom
/**
 * Package B wiring in the page view: a person's erase, merge and move
 * re-derive a highlight's text from the text layer (clearing `textStale`);
 * without a layer the text is kept and flagged stale; the selection driver's
 * `textStale` reaches the new highlight; host adds never re-extract.
 *
 * jsdom has no layout, so text extraction is replaced by one line of fake
 * characters: "HELLOWORLD", 10 page units per character from x = 0.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { createAnnotationDocument } from "../document/annotation-document";
import type { AnnotationDocument } from "../document/annotation-document";
import { createPageView, type PageView } from "../page-view";
import type { TextHighlightShape } from "../shapes/text-highlight/types";
import type { Bounds } from "../types/geometry";
import { drag, installCanvasStubs, mountDoodl } from "./doodl-harness";

const LINE = "HELLOWORLD";

vi.mock("../shapes/common/utils/text-intersection", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    extractTextFromBounds: (_layer: unknown, rect: Bounds) =>
      LINE.slice(Math.round(rect.x / 10), Math.round((rect.x + rect.width) / 10)),
  };
});

function hl(id: string, x: number, width: number, text: string): TextHighlightShape {
  return {
    id,
    type: "text-highlight",
    rects: [{ x, y: 0, width, height: 20 }],
    text,
    style: { fill: "#ff0", fillOpacity: 0.4, stroke: "none", strokeWidth: 0 },
  };
}

interface Setup {
  doc: AnnotationDocument;
  view: PageView;
  canvas: HTMLCanvasElement;
  layer: HTMLElement | null;
}

let current: Setup | null = null;

function setup(options: { layer?: boolean; mergeHighlights?: boolean } = {}): Setup {
  installCanvasStubs();
  const canvas = document.createElement("canvas");
  canvas.width = 200;
  canvas.height = 100;
  document.body.appendChild(canvas);
  let layer: HTMLElement | null = null;
  if (options.layer !== false) {
    layer = document.createElement("div");
    layer.textContent = LINE;
    document.body.appendChild(layer);
  }
  const doc = createAnnotationDocument();
  const view = createPageView(doc, "p", canvas, {
    textLayer: layer,
    mergeHighlights: options.mergeHighlights,
  });
  current = { doc, view, canvas, layer };
  return current;
}

afterEach(() => {
  if (current) {
    current.view.destroy();
    current.canvas.remove();
    current.layer?.remove();
    current = null;
  }
});

function only(doc: AnnotationDocument): TextHighlightShape {
  const shapes = doc.getPageShapes("p");
  expect(shapes).toHaveLength(1);
  return shapes[0] as unknown as TextHighlightShape;
}

describe("highlight text follows a person's edits", () => {
  it("a merge re-derives the text from the layer", () => {
    const { doc, view } = setup();
    doc.setPageShapes("p", [hl("h1", 0, 50, "HELLO")]);
    doc.setTool("text-highlight");
    view.applyTextSelection([{ x: 40, y: 0, width: 60, height: 20 }], "OWORLD");
    const merged = only(doc);
    expect(merged.text).toBe("HELLOWORLD");
    expect(merged.textStale).toBeUndefined();
    expect(doc.undoCount).toBe(1);
  });

  it("an erase re-derives the text of what is left, and one undo restores it", () => {
    const { doc, view } = setup();
    doc.setPageShapes("p", [hl("h1", 0, 100, "HELLOWORLD")]);
    doc.setTool("text-unhighlight");
    view.applyTextSelection([{ x: 0, y: 0, width: 50, height: 20 }], "HELLO");
    const left = only(doc);
    expect(left.text).toBe("WORLD");
    expect(left.textStale).toBeUndefined();
    doc.undo();
    expect(only(doc).text).toBe("HELLOWORLD");
  });

  it("without a text layer an erase keeps the stored text and flags it stale", () => {
    const { doc, view } = setup({ layer: false });
    doc.setPageShapes("p", [hl("h1", 0, 100, "HELLOWORLD")]);
    doc.setTool("text-unhighlight");
    view.applyTextSelection([{ x: 0, y: 0, width: 50, height: 20 }], "HELLO");
    const left = only(doc);
    expect(left.text).toBe("HELLOWORLD");
    expect(left.textStale).toBe(true);
  });

  it("a move re-derives the text and clears textStale", () => {
    const { doc, canvas } = setup();
    const stale: TextHighlightShape = { ...hl("h1", 0, 50, "HELLO"), textStale: true };
    doc.setPageShapes("p", [stale]);
    doc.select(["h1"]);
    drag(canvas, [20, 10], [70, 10]);
    const moved = only(doc);
    expect(moved.rects[0]).toMatchObject({ x: 50 });
    expect(moved.text).toBe("WORLD");
    expect(moved.textStale).toBeUndefined();
  });

  it("the selection driver's textStale reaches the new highlight", () => {
    const { doc, view } = setup({ mergeHighlights: false });
    doc.setTool("text-highlight");
    view.applyTextSelection([{ x: 0, y: 0, width: 50, height: 20 }], "HEL LO", {
      textStale: true,
    });
    const added = only(doc);
    expect(added.text).toBe("HEL LO");
    expect(added.textStale).toBe(true);
  });
});

describe("host adds never re-extract", () => {
  it("Doodl.addShape merges a highlight without deriving text (stale), and keeps rect text", () => {
    const layer = document.createElement("div");
    layer.textContent = LINE;
    document.body.appendChild(layer);
    const m = mountDoodl({ textLayer: layer });
    try {
      m.doodl.addShape(hl("h1", 0, 50, "HELLO"));
      m.doodl.addShape(hl("h2", 40, 60, "OWORLD"));
      const shapes = m.doodl.getShapes() as TextHighlightShape[];
      expect(shapes).toHaveLength(1);
      expect(shapes[0]!.text).not.toBe("HELLOWORLD");
      expect(shapes[0]!.textStale).toBe(true);

      m.doodl.addShape({
        id: "r1",
        type: "rect",
        x: 0,
        y: 40,
        width: 50,
        height: 20,
        text: "as given",
        style: { stroke: "#000", strokeWidth: 1 },
      } as never);
      expect(m.doodl.getShapes().find((s) => s.id === "r1")?.text).toBe("as given");
    } finally {
      m.destroy();
      layer.remove();
    }
  });
});
