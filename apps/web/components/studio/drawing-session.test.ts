import type { DrawShape } from "@n-uf/doodl";
import { describe, expect, it } from "vitest";
import { createDrawingSession } from "./drawing-session";

const mark = (id: string, page?: number, x = 0) => ({ shape: { id, type: "rect", x } as unknown as DrawShape, page });
const drawing = (id: string) => ({ id, name: id, seen: 1 });
const yes = () => true;
const no = () => false;

describe("writing", () => {
  it("only an edit, only into the open drawing, only on its document", () => {
    const s = createDrawingSession();
    expect(s.toWrite("web", [mark("a")])).toBeNull();
    s.follow("web", drawing("x"), [mark("a")]);
    expect(s.toWrite("web", [mark("a")])).toBeNull();
    expect(s.toWrite("sample:guide", [mark("b")])).toBeNull();
    expect(s.toWrite("web", [mark("a"), mark("b")])?.id).toBe("x");
    expect(s.toWrite("web", [])?.id).toBe("x"); // clearing the page is an edit too
  });

  it("the same mark on another page is an edit", () => {
    const s = createDrawingSession();
    s.follow("p", drawing("x"), [mark("a", 1)]);
    expect(s.toWrite("p", [mark("a", 2)])?.id).toBe("x");
  });

  it("each document goes on with its own drawing, until its document closes", () => {
    const s = createDrawingSession();
    s.follow("web", drawing("x"), [mark("a")]);
    s.follow("p", drawing("y"), [mark("b", 1)]);
    expect([s.toWrite("web", [])?.id, s.toWrite("p", [])?.id]).toEqual(["x", "y"]);
    s.setAside("p", [mark("mine", 1)], [], yes);
    s.keepOnly(["web"]);
    expect([s.toWrite("web", [])?.id, s.toWrite("p", []), s.isCovered("p")]).toEqual(["x", null, false]);
  });

  it("never into a drawing that is only shown as a copy", () => {
    const s = createDrawingSession();
    s.follow("web", drawing("x"), [mark("a")]);
    s.copy("web", "old", [mark("o")]);
    expect(s.open("web")).toBeNull();
    expect(s.toWrite("web", [mark("o"), mark("b")])).toBeNull();
  });

  it("nothing after its end", () => {
    const s = createDrawingSession();
    s.follow("web", drawing("x"), [mark("a")]);
    s.end("web");
    expect(s.toWrite("web", [mark("b")])).toBeNull();
  });
});

describe("marks that are in no drawing", () => {
  it("are set aside per document and come back once", () => {
    const s = createDrawingSession();
    expect(s.setAside("web", [mark("a")], [mark("n")], yes)).toBe(true);
    expect([s.isCovered("web"), s.isCovered("p")]).toEqual([true, false]);
    s.follow("web", drawing("x"), [mark("n")]);
    expect(s.takeBack("web", [mark("n")], yes)).toEqual([mark("a")]);
    expect([s.isCovered("web"), s.open("web")]).toEqual([false, null]);
  });

  it("are covered by a drawing or a copy, and choosing the document closes it", () => {
    const s = createDrawingSession();
    s.follow("web", drawing("x"), [mark("n")]);
    s.copy("p", "old", [mark("o", 1)]);
    expect([s.isCovered("web"), s.isCovered("p"), s.isCovered("q")]).toEqual([true, true, false]);
    expect([s.takeBack("web", [mark("n")], yes), s.takeBack("p", [mark("o", 1)], yes)]).toEqual([[], []]);
    expect([s.isCovered("web"), s.isCovered("p")]).toEqual([false, false]);
  });

  it("are told of, on the page and set aside, and not those a drawing has or will have", () => {
    const s = createDrawingSession();
    expect([s.hasUnsaved("web", [], yes), s.hasUnsaved("web", [mark("a")], yes)]).toEqual([false, true]);
    s.follow("web", drawing("x"), [mark("a")]);
    expect([s.hasUnsaved("web", [mark("a")], yes), s.hasUnsaved("web", [mark("a"), mark("b")], yes)]).toEqual([false, false]);
    s.setAside("web", [mark("mine")], [mark("a")], no);
    expect(s.hasUnsaved("web", [mark("a")], yes)).toBe(true);
    s.copy("p", "old", [mark("o", 1)]);
    expect([s.hasUnsaved("p", [mark("o", 1)], yes), s.hasUnsaved("p", [mark("o", 2)], yes)]).toEqual([false, true]);
  });

  it("an untouched copy of an old drawing is not mixed in, an edited one is", () => {
    const s = createDrawingSession();
    const show = () => {
      s.setAside("web", [mark("mine")], [mark("o")], yes);
      s.copy("web", "old", [mark("o")]);
    };
    show();
    expect(s.takeBack("web", [mark("o")], yes)).toEqual([mark("mine")]);
    show();
    expect(s.takeBack("web", [mark("o"), mark("b")], yes)).toEqual([mark("o"), mark("b"), mark("mine")]);
  });

  it("saved marks, an empty page and the very marks that open are not set aside", () => {
    const s = createDrawingSession();
    s.follow("web", drawing("x"), [mark("a")]);
    expect(s.setAside("web", [mark("a")], [mark("n")], yes)).toBe(false);
    expect(s.setAside("web", [], [mark("n")], yes)).toBe(false);
    expect(s.setAside("web", [mark("n")], [mark("n")], yes)).toBe(false);
  });

  it("marks of a drawing that was deleted, not written yet, or refused by the storage are", () => {
    const s = createDrawingSession();
    s.follow("web", drawing("x"), [mark("a")]);
    expect(s.setAside("web", [mark("a")], [mark("n")], no)).toBe(true);
    expect(s.setAside("web", [mark("a", undefined, 5)], [mark("n")], yes)).toBe(true);
    s.end("web");
    expect(s.setAside("web", [mark("a")], [mark("n")], yes)).toBe(true);
  });

  it("two lots are kept together, a mark in both as it was last", () => {
    const s = createDrawingSession();
    s.setAside("web", [mark("a"), mark("b")], [], yes);
    s.setAside("web", [mark("b", undefined, 9), mark("c")], [mark("n")], yes);
    expect(s.takeBack("web", [mark("d")], yes)).toEqual([mark("d"), mark("b", undefined, 9), mark("c"), mark("a")]);
  });
});
