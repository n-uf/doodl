import type { DrawShape } from "@n-uf/doodl";
import { describe, expect, it } from "vitest";
import type { DrawingDocument, PlacedShape } from "@/lib/drawings";
import { createDrawingSession } from "./drawing-session";

const DOCUMENTS: Record<string, DrawingDocument> = { web: { kind: "web" }, "sample:p": { kind: "sample", id: "p" } };
const mark = (id: string, page?: number, x = 0): PlacedShape => ({ shape: { id, type: "rect", x } as unknown as DrawShape, page });
const drawing = (id: string) => ({ id, name: id, seen: 1 });

/** A session with these marks on the web page and the PDF. */
function begin(web: PlacedShape[] = [], pdf: PlacedShape[] = []) {
  const s = createDrawingSession();
  const on = (key: string, marks: PlacedShape[]) => s.note(DOCUMENTS[key]!, marks);
  on("web", web);
  on("sample:p", pdf);
  /** What an edit of the document would be written into now. */
  const into = (key: string) => (s.state(key).edited ? (s.state(key).open?.id ?? null) : null);
  return { ...s, on, into };
}

describe("writing", () => {
  it("only an edit, only into the open drawing, only on its document", () => {
    const s = begin([mark("a")]);
    expect(s.into("web")).toBeNull();
    s.follow("web", drawing("x"));
    expect(s.into("web")).toBeNull();
    s.on("sample:p", [mark("b", 1)]);
    expect(s.into("sample:p")).toBeNull();
    for (const edit of [[mark("a"), mark("b")], [mark("a", undefined, 5)], []]) {
      s.on("web", edit); // clearing the page is an edit too
      expect(s.into("web")).toBe("x");
    }
    s.on("web", [mark("a")]);
    expect(s.into("web")).toBeNull();
  });

  it("the same mark on another page is an edit", () => {
    const s = begin([], [mark("a", 1)]);
    s.follow("sample:p", drawing("x"));
    s.on("sample:p", [mark("a", 2)]);
    expect(s.into("sample:p")).toBe("x");
  });

  it("each document goes on with its own drawing, until its document closes", () => {
    const s = begin([mark("a")], [mark("b", 1)]);
    s.follow("web", drawing("x"));
    s.follow("sample:p", drawing("y"));
    s.on("web", []);
    s.on("sample:p", []);
    expect([s.into("web"), s.into("sample:p")]).toEqual(["x", "y"]);
    s.keepOnly(["web"]);
    expect(s.keys()).toEqual(["web"]);
    s.on("sample:p", []);
    expect(s.state("sample:p")).toMatchObject({ open: null, covered: false, unsaved: false });
  });

  it("never into a drawing that is only shown as a copy", () => {
    const s = begin([mark("o")]);
    s.follow("web", drawing("x"));
    s.copy("web", "old");
    expect(s.state("web")).toMatchObject({ open: null, unsaved: false, covered: true });
    s.on("web", [mark("o"), mark("b")]);
    expect([s.into("web"), s.state("web").unsaved]).toEqual([null, true]);
  });

  it("a problem counts while the marks differ from what is stored, and is news once", () => {
    const s = begin([mark("a")]);
    s.follow("web", drawing("x"));
    s.on("web", [mark("a"), mark("b")]);
    expect([s.failed("web", "full"), s.failed("web", "full"), s.recovered("web")]).toEqual([true, false, false]);
    expect(s.state("web")).toMatchObject({ problem: "full", unsaved: false });
    s.on("web", [mark("a")]);
    expect(s.state("web").problem).toBeNull();
    expect([s.recovered("web"), s.recovered("web")]).toEqual([true, false]);
  });

  it.each(["deleted", "changed", "damaged"] as const)("a drawing that is %s takes no more, and the marks are unsaved", (reason) => {
    const s = begin([mark("a")]);
    s.follow("web", drawing("x"));
    s.failed("web", reason);
    expect(s.state("web")).toMatchObject({ open: null, problem: null, unsaved: true });
  });
});

describe("a drawing that is no longer stored", () => {
  it("is open nowhere, and one that is takes its present name", () => {
    const s = begin([mark("a")], [mark("b", 1)]);
    s.follow("web", drawing("x"));
    s.follow("sample:p", drawing("y"));
    s.check((id) => (id === "y" ? { name: "New name" } : null));
    expect(s.state("web")).toMatchObject({ open: null, unsaved: true });
    expect(s.state("sample:p")).toMatchObject({ open: { id: "y", name: "New name" }, unsaved: false });
  });

  it("deleted here: its marks go from the document on screen, and stay unsaved on another", () => {
    const s = begin([mark("a")], [mark("a", 1)]);
    s.follow("web", drawing("x"));
    s.follow("sample:p", drawing("x"));
    s.remove("x", "web");
    expect([s.state("web"), s.state("sample:p")].map((state) => [state.open, state.unsaved])).toEqual([[null, false], [null, true]]);
    expect([s.takeBack("web"), s.takeBack("sample:p")]).toEqual([[], [mark("a", 1)]]);
  });

  it("deleted here with an edit it never got: all of the page stays", () => {
    const s = begin([mark("a")]);
    s.follow("web", drawing("x"));
    s.on("web", [mark("a"), mark("b")]);
    s.failed("web", "full");
    s.remove("x", "web");
    expect(s.takeBack("web")).toEqual([mark("a"), mark("b")]);
  });

  it("brought back: is open again where its marks still are, and nothing else is", () => {
    const s = begin([mark("a")], [mark("a", 1)]);
    s.follow("web", drawing("x"));
    s.follow("sample:p", drawing("x"));
    const closed = s.remove("x", "none");
    s.on("sample:p", [mark("a", 1), mark("b", 1)]);
    s.bringBack("x", 2, closed); // with marks from another tab
    expect(s.state("web").open).toBeNull();
    s.bringBack("x", 1, closed);
    expect([s.state("web").open?.id, s.state("sample:p").open]).toEqual(["x", null]);
    const again = s.remove("x", "none");
    s.follow("web", drawing("other"));
    s.bringBack("x", 1, again);
    expect(s.state("web").open?.id).toBe("other");
  });
});

describe("marks that are in no drawing", () => {
  it("are set aside per document and come back once", () => {
    const s = begin([mark("a")]);
    expect(s.setAside("web", [mark("n")])).toBe(true);
    s.on("web", [mark("n")]);
    s.follow("web", drawing("x"));
    expect([s.state("web"), s.state("sample:p")].map((state) => [state.covered, state.unsaved])).toEqual([[true, true], [false, false]]);
    expect(s.takeBack("web")).toEqual([mark("a")]);
    s.on("web", [mark("a")]);
    expect(s.state("web")).toMatchObject({ open: null, covered: false, unsaved: true });
  });

  it("an untouched copy of an old drawing is not mixed in, an edited one is", () => {
    const s = begin();
    const show = () => {
      s.on("web", [mark("mine")]);
      s.setAside("web", [mark("o")]);
      s.on("web", [mark("o")]);
      s.copy("web", "old");
    };
    show();
    expect(s.takeBack("web")).toEqual([mark("mine")]);
    show();
    s.on("web", [mark("o"), mark("b")]);
    expect(s.takeBack("web")).toEqual([mark("o"), mark("b"), mark("mine")]);
  });

  it("saved marks, an empty page and the very marks that open are not set aside", () => {
    const saved = begin([mark("a")]);
    saved.follow("web", drawing("x"));
    expect(saved.setAside("web", [mark("n")])).toBe(false);
    expect(begin().setAside("web", [mark("n")])).toBe(false);
    expect(begin([mark("n")]).setAside("web", [mark("n")])).toBe(false);
  });

  it("marks that the open drawing has not got yet are", () => {
    const s = begin([mark("a")]);
    s.follow("web", drawing("x"));
    s.on("web", [mark("a", undefined, 5)]);
    expect(s.setAside("web", [mark("n")])).toBe(true);
    expect(s.state("web").open).toBeNull();
  });

  it("two lots are kept together, a mark in both as it was last", () => {
    const s = begin([mark("a"), mark("b")]);
    s.setAside("web", []);
    s.on("web", [mark("b", undefined, 9), mark("c")]);
    s.setAside("web", [mark("n")]);
    s.on("web", [mark("d")]);
    expect(s.takeBack("web")).toEqual([mark("d"), mark("b", undefined, 9), mark("c"), mark("a")]);
  });
});
