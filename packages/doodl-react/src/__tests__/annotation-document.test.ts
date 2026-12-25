/** The document the components make, and how a `shapes` prop gets into it. */
import { createDocument } from "@n-uf/doodl";
import { createHistory } from "@n-uf/doodl/history";
import { createRect, createTextMarkup } from "@n-uf/doodl/shapes";
import { describe, expect, it, vi } from "vitest";
import { annotationSchema, createAnnotationDocument, createAnnotationTools, setPageShapes, type AnnotationShape } from "../annotation-document";

const rect = (id: string, x = 0): AnnotationShape => createRect({ id, x, y: 0, width: 10, height: 10 });
const idsOn = (doc: ReturnType<typeof createAnnotationDocument>, page = "main"): string[] => doc.getPageSnapshot(page).map(({ id }) => id);

describe("createAnnotationDocument", () => {
  it("has every tool, undo and the animations", () => {
    const doc = createAnnotationDocument();
    expect(doc.getSnapshot().tool).toBe("select");
    expect(doc.tools.map(({ id }) => id)).toEqual(
      expect.arrayContaining(["rect", "ellipse", "line", "arrow", "freehand", "highlighter", "polygon", "text", "eraser", "text-highlight", "text-underline", "text-strikeout", "text-squiggly", "text-erase"])
    );
    expect(doc.hasHistory).toBe(true);
    expect(doc.effects).not.toBeNull();
  });

  it("draws highlights crisp: it sets no renderer of its own", () => {
    expect(createAnnotationDocument().renderConfig.markupRenderer).toBeUndefined();
  });

  it("leaves undo and animations out where they are not wanted", () => {
    const doc = createAnnotationDocument({ history: false, effects: false });
    expect(doc.hasHistory).toBe(false);
    expect(doc.effects).toBeNull();
  });

  it("has an undo for each page if asked", () => {
    const doc = createAnnotationDocument({ history: { mode: "per-page" }, pages: [{ id: "1" }, { id: "2" }] });
    doc.transact("Add", (tx) => tx.add("1", rect("a")));
    doc.transact("Add", (tx) => tx.add("2", rect("b")));
    expect(doc.undo("1")).toBe(true);
    expect([idsOn(doc, "1"), idsOn(doc, "2")]).toEqual([[], ["b"]]);
  });
});

describe("createAnnotationTools", () => {
  const overrides = (colors?: "tool" | "document") => createAnnotationTools({ colors }).filter(({ styleOverride }) => styleOverride);

  it("lets markers draw in their own colours, or in the document's", () => {
    expect(overrides().map(({ id }) => id)).toContain("text-highlight");
    expect(overrides("document")).toEqual([]);
  });
});

describe("setPageShapes", () => {
  it("adds, replaces, removes and orders, in one transaction", () => {
    const [a, b, c] = [rect("a"), rect("b"), rect("c")];
    const doc = createAnnotationDocument({ pages: [{ id: "main", shapes: [a, b] }] });
    const onChange = vi.fn();
    doc.on("change", onChange);
    const moved = rect("a", 5);
    setPageShapes(doc, "main", [c, moved]);
    expect(doc.getPageSnapshot("main")).toEqual([c, moved]);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("does nothing for what is there already, also when it is a copy", () => {
    const doc = createAnnotationDocument({ pages: [{ id: "main", shapes: [rect("a"), rect("b")] }] });
    const before = doc.getSnapshot();
    setPageShapes(doc, "main", [rect("a"), rect("b")]);
    expect(doc.getSnapshot()).toBe(before);
  });

  it("is not in the undo, and the user's own steps still are", () => {
    const doc = createAnnotationDocument();
    setPageShapes(doc, "main", [rect("loaded")]);
    expect(doc.canUndo()).toBe(false);
    doc.transact("Add", (tx) => tx.add("main", rect("drawn")));
    setPageShapes(doc, "main", [rect("loaded"), rect("drawn", 3)]);
    expect(doc.undo()).toBe(true);
    expect(idsOn(doc)).toEqual(["loaded"]);
    expect(doc.canUndo()).toBe(false);
  });

  it("is not in the undo of any document with createHistory, and says that it is a sync", () => {
    const doc = createDocument({ schema: annotationSchema, history: createHistory() });
    const changes: (readonly [string, boolean])[] = [];
    doc.on("change", ({ origin, recordHistory }) => changes.push([origin, recordHistory]));
    setPageShapes(doc, "main", [rect("loaded")]);
    expect(changes).toEqual([["sync", false]]);
    expect(doc.canUndo()).toBe(false);
  });

  it("can be a step, with another origin", () => {
    const doc = createAnnotationDocument();
    setPageShapes(doc, "main", [rect("a")], { origin: "host" });
    expect(doc.undo()).toBe(true);
    expect(idsOn(doc)).toEqual([]);
  });

  it("brings a shape over from another page", () => {
    const doc = createAnnotationDocument({ pages: [{ id: "1", shapes: [rect("a")] }, { id: "2" }] });
    setPageShapes(doc, "2", [rect("a", 4)]);
    expect([idsOn(doc, "1"), idsOn(doc, "2")]).toEqual([[], ["a"]]);
  });

  it("keeps the selection of what stays", () => {
    const doc = createAnnotationDocument({ pages: [{ id: "main", shapes: [rect("a"), rect("b")] }] });
    doc.select(["a", "b"]);
    setPageShapes(doc, "main", [rect("b"), createTextMarkup({ id: "m", kind: "underline", rects: [], text: "" })]);
    expect(doc.getSelection().ids).toEqual(["b"]);
  });
});
