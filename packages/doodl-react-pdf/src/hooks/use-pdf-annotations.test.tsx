import { createRect } from "@n-uf/doodl/shapes";
import { serializeState } from "@n-uf/doodl/state";
import { createAnnotationDocument, type AnnotationShape } from "@n-uf/doodl-react";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parsePdfAnnotations, pdfPageId, pdfPageNumber } from "../pdf-document";
import { renderHookLite } from "../test-utils/dom";
import type { PdfPageShapes } from "../types";
import { usePdfAnnotations } from "./use-pdf-annotations";

const rect = (id: string): AnnotationShape => createRect({ id, x: 1, y: 2, width: 3, height: 4 });
const setup = (initialAnnotations?: PdfPageShapes) =>
  renderHookLite((props: { initialAnnotations?: PdfPageShapes }) => usePdfAnnotations(props), { initialAnnotations });

afterEach(() => vi.restoreAllMocks());

describe("page ids", () => {
  it("are the page's number as text, and nothing else is one", () => {
    expect(pdfPageNumber(pdfPageId(12))).toBe(12);
    for (const id of ["main", "", "0", "-1", "1.5", "01", " 1"]) expect(pdfPageNumber(id)).toBeNull();
  });
});

describe("usePdfAnnotations", () => {
  it("says what its document says, by page number", () => {
    const hook = setup();
    const { doc } = hook.current;
    act(() => {
      doc.setPage("10");
      doc.setPage("2");
      doc.transact("Add", (tx) => {
        tx.add("10", rect("j"));
        tx.add("2", rect("b"));
      });
    });
    expect([...hook.current.annotations.keys()]).toEqual([2, 10]);
    expect(hook.current.getPageAnnotations(10)).toBe(doc.getPageSnapshot("10"));
    expect(hook.current.getAllShapesFlat().map(({ id }) => id)).toEqual(["b", "j"]);
  });

  it("gives the same map until a shape changes", () => {
    const hook = setup(new Map([[1, [rect("a")]]]));
    const { annotations, doc } = hook.current;
    act(() => doc.setTool("rect"));
    expect(hook.current.annotations).toBe(annotations);
  });

  it("sets a page that was never shown, and undo does not take it back", () => {
    const hook = setup();
    act(() => hook.current.setPageAnnotations(4, [rect("a")]));
    expect(hook.current.getPageAnnotations(4)).toHaveLength(1);
    expect(hook.current.doc.canUndo("4")).toBe(false);
  });

  it("has an undo for each page, and one step for clearing them all", () => {
    const hook = setup(new Map([[1, [rect("a")]], [2, [rect("b")]]]));
    const { doc } = hook.current;
    act(() => hook.current.clearAllAnnotations());
    expect(hook.current.annotations.size).toBe(0);
    act(() => void doc.undo("2"));
    expect(hook.current.annotations.size).toBe(2);
  });

  it("takes annotations that are loaded later, once", () => {
    const hook = setup(new Map());
    hook.rerender({ initialAnnotations: new Map([[3, [rect("late")]]]) });
    expect(hook.current.getPageAnnotations(3)).toHaveLength(1);
    hook.rerender({ initialAnnotations: new Map([[3, []]]) });
    expect(hook.current.getPageAnnotations(3)).toHaveLength(1);
  });

  it("round-trips through JSON, and takes away what is not in the file", () => {
    const hook = setup(new Map([[2, [rect("b")]]]));
    const saved = hook.current.exportAnnotations();
    expect(JSON.parse(saved)).toMatchObject({ format: "doodl.state", version: 2, pages: [{ id: "2", shapes: [{ id: "b" }] }] });
    act(() => hook.current.setPageAnnotations(5, [rect("e")]));
    act(() => expect(hook.current.importAnnotations(saved)).toBe(true));
    expect([...hook.current.annotations]).toEqual([[2, [rect("b")]]]);
  });

  it("refuses what is no file of annotations, and changes nothing", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const hook = setup(new Map([[1, [rect("a")]]]));
    for (const json of ["", "{", "[1", JSON.stringify({ version: 1, pages: [{ shapes: [] }] }), JSON.stringify({ version: 7, pages: [] })]) {
      expect(hook.current.importAnnotations(json)).toBe(false);
    }
    expect(warn).toHaveBeenCalledTimes(5);
    expect(hook.current.annotations.size).toBe(1);
  });

  it("refuses a drawing that is no PDF's, also beside pages of one, and changes nothing", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const hook = setup(new Map([[1, [rect("a")]]]));
    const { doc } = hook.current;
    const before = doc.getSnapshot();
    const drawing = (...pages: string[]) => JSON.stringify(serializeState(createAnnotationDocument({ pages: pages.map((id) => ({ id, shapes: [rect(`on ${id}`)] })) })));
    for (const json of [drawing("main"), drawing("2", "main"), JSON.stringify({ version: 1, shapes: [rect("old")] })]) {
      act(() => expect(hook.current.importAnnotations(json)).toBe(false));
    }
    expect(doc.getSnapshot()).toBe(before);
  });

  it("leaves out a page that is no PDF's and is empty", () => {
    const hook = setup();
    const json = JSON.stringify(serializeState(createAnnotationDocument({ pages: [{ id: "main" }, { id: "2", shapes: [rect("b")] }] })));
    act(() => expect(hook.current.importAnnotations(json)).toBe(true));
    expect(hook.current.doc.pageIds).toEqual(["1", "2"]);
    expect([...hook.current.annotations.keys()]).toEqual([2]);
  });
});

describe("the files of 26.x", () => {
  it("are read: pages by number, highlights as text markup, degrees as radians", () => {
    const old = {
      version: 1,
      pages: [
        { pageNumber: 1, shapes: [{ ...rect("r"), rotation: 180 }] },
        { pageNumber: 12, shapes: [{ id: "h", type: "text-highlight", rects: [{ x: 1, y: 1, width: 9, height: 9 }], text: "hi", style: {} }, { type: "junk" }] },
      ],
    };
    const { state, dropped, sourceVersion } = parsePdfAnnotations(JSON.stringify(old));
    expect(sourceVersion).toBe(1);
    expect(state.pages).toMatchObject([
      { id: "1", shapes: [{ id: "r", rotation: Math.PI }] },
      { id: "12", shapes: [{ id: "h", type: "text-markup", kind: "highlight", text: "hi" }] },
    ]);
    expect(dropped).toHaveLength(1);
  });
});
