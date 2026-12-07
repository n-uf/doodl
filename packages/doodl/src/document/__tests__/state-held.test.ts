/**
 * Marks with no page to be on (held), a save that walks every page that holds marks, and
 * a load that is one set of events.
 */

import { describe, expect, it } from "vitest";
import type { DrawShape } from "../../shapes/common/types/shape";
import { createAnnotationDocument } from "../annotation-document";
import { addMarks, ids, makeDoc, rect, record } from "./helpers";

const on = (id: string, pageId: string, x = 0): DrawShape => ({ ...rect(id, x), pageId }) as DrawShape;
const saved = (doc: ReturnType<typeof makeDoc>["doc"]) =>
  (JSON.parse(doc.exportJSON()) as { shapes: Array<{ id: string; pageId?: string }> }).shapes;

describe("marks with no page to be on are held", () => {
  it("not drawn, not selectable, not in the history, counted, and written back unchanged", () => {
    const { doc } = makeDoc();
    const result = doc.setState({ version: 1, shapes: [on("a", "1"), on("lost", "7", 5), rect("loose", 9)] });
    expect(result.unplaced).toBe(2);
    expect(ids(doc.getAllShapes())).toEqual(["a"]);
    expect(doc.getShape("lost")).toBeUndefined();
    doc.select(["lost"]);
    expect(doc.getSelection().ids).toEqual([]);
    expect(doc.undoCount).toBe(0);
    // written back as loaded: with its pageId, and the pageless one without
    const out = saved(doc);
    expect(out.map((s) => s.id)).toEqual(["a", "lost", "loose"]);
    expect(out[1]?.pageId).toBe("7");
    expect(out[2]).not.toHaveProperty("pageId");
  });

  it("definePage places the marks held for that page, as a host sync with no history", () => {
    const { doc } = makeDoc();
    doc.setState({ version: 1, shapes: [on("a", "1"), on("lost", "7", 5)] });
    const events = record(doc, ["shapesChange", "change", "historyChange"]);
    doc.definePage(7, { width: 100, height: 100 });
    expect(ids(doc.getPageShapes("7"))).toEqual(["lost"]);
    expect(doc.pageOf("lost")).toBe("7");
    expect(doc.undoCount).toBe(0);
    expect(events.log.map((e) => e[0])).toEqual(["shapesChange", "change"]);
    // nothing is held any more
    expect(saved(doc).map((s) => s.id)).toEqual(["a", "lost"]);
    doc.removePage(7, { discardShapes: true });
    doc.definePage(7, { width: 100, height: 100 });
    expect(doc.getPageShapes("7")).toEqual([]);
  });

  it("a mark that names no page goes to the page of a document that becomes a one-page document", () => {
    const doc = createAnnotationDocument({ warn: () => {} });
    expect(doc.setState({ version: 1, shapes: [rect("loose")] }).unplaced).toBe(1);
    doc.definePage("only", { width: 100, height: 100 });
    expect(doc.pageOf("loose")).toBe("only");
    expect(saved(doc)[0]).not.toHaveProperty("pageId");
  });

  it("a one-page document puts every mark on its page, whatever pageId the file names", () => {
    const first = makeDoc().doc;
    addMarks(first, [["1", rect("a")], ["2", rect("b", 40)], ["3", rect("c", 70)]]);
    const file = first.exportJSON();
    expect(saved(first).map((s) => s.pageId)).toEqual(["1", "2", "3"]);

    const one = createAnnotationDocument({ pages: [{ id: "main", width: 100, height: 100 }], warn: () => {} });
    expect(JSON.parse(JSON.stringify(one.importJSON(file)))).toEqual({ version: 1, dropped: 0, unplaced: 0 });
    expect(ids(one.getPageShapes("main"))).toEqual(["a", "b", "c"]);
    expect(one.getPageShapes("main").every((s) => s.pageId === "main")).toBe(true);
    // and it saves as a one-page file
    expect(saved(one).every((s) => !("pageId" in s))).toBe(true);
  });

  it("a document that reaches one page later through definePage places only the marks held for that page (a lazy host)", () => {
    // a three-page file, loaded before any page exists; the host defines page 3 first
    const doc = createAnnotationDocument({ warn: () => {} });
    const file = { version: 1, shapes: [on("a", "1"), on("b", "2", 40), on("c", "3", 70), on("c2", "3", 75)] };
    expect(doc.setState(file).unplaced).toBe(4);
    doc.definePage("3", { width: 100, height: 100 });
    // exactly one page now, but only page 3's marks are placed; the others wait
    expect(ids(doc.getPageShapes("3"))).toEqual(["c", "c2"]);
    expect(doc.getPageShapes("1")).toEqual([]);
    expect(saved(doc).map((s) => s.id).sort()).toEqual(["a", "b", "c", "c2"]);
    doc.definePage("1", { width: 100, height: 100 });
    doc.definePage("2", { width: 100, height: 100 });
    expect(ids(doc.getPageShapes("1"))).toEqual(["a"]);
    expect(ids(doc.getPageShapes("2"))).toEqual(["b"]);
    // saved in page order: the order the pages were defined in (3, 1, 2)
    expect(saved(doc).map((s) => `${s.id}@${s.pageId}`)).toEqual(["c@3", "c2@3", "a@1", "b@2"]);
  });

  it("marks that name no page are placed once the document is a one-page document; the others stay held", () => {
    const doc = createAnnotationDocument({ warn: () => {} });
    expect(doc.setState({ version: 1, shapes: [on("x", "p"), on("y", "q"), rect("z")] }).unplaced).toBe(3);
    doc.definePage("only", { width: 100, height: 100 });
    expect(ids(doc.getPageShapes("only"))).toEqual(["z"]);
    expect(saved(doc).map((s) => s.id)).toEqual(["x", "y", "z"]);
    doc.definePage("p", { width: 100, height: 100 });
    expect(ids(doc.getPageShapes("p"))).toEqual(["x"]);
  });

  it("a held mark is written back where it stood in the file", () => {
    const doc = createAnnotationDocument({ pages: [{ id: "1", width: 10, height: 10 }, { id: "2", width: 10, height: 10 }], warn: () => {} });
    doc.setState({ version: 1, shapes: [on("a", "1"), on("lost", "7", 5), on("b", "1", 9), on("c", "2", 3)] });
    expect(saved(doc).map((s) => s.id)).toEqual(["a", "lost", "b", "c"]);
    // marks added in the meantime come after what was placed; a held mark first in the file stays first
    const first = createAnnotationDocument({ pages: [{ id: "1", width: 10, height: 10 }, { id: "2", width: 10, height: 10 }], warn: () => {} });
    first.setState({ version: 1, shapes: [on("lost", "7"), on("a", "1")] });
    expect(saved(first).map((s) => s.id)).toEqual(["lost", "a"]);
    // and a one-page load: [a@1, lost@7, b@1] with page 1 only. Everything lands on page 1, nothing is held
    const one = createAnnotationDocument({ pages: [{ id: "1", width: 10, height: 10 }], warn: () => {} });
    one.setState({ version: 1, shapes: [on("a", "1"), on("lost", "7", 5), on("b", "1", 9)] });
    expect(saved(one).map((s) => s.id)).toEqual(["a", "lost", "b"]);
  });

  it("a held mark keeps its place when the document has two pages and the file names a third", () => {
    const { doc } = makeDoc();
    doc.setState({ version: 1, shapes: [on("a", "1"), on("lost", "7", 5), on("b", "1", 9)] });
    expect(ids(doc.getPageShapes("1"))).toEqual(["a", "b"]);
    expect(saved(doc).map((s) => s.id)).toEqual(["a", "lost", "b"]);
    // a mark added later goes after the placed ones; the held mark stays between a and b's slot
    doc.transact("Add", (b) => b.add("2", rect("later", 60)));
    expect(saved(doc).map((s) => s.id)).toEqual(["a", "lost", "b", "later"]);
  });

  it("a mark that names no page stays held when the document has several pages", () => {
    const doc = createAnnotationDocument({ warn: () => {} });
    doc.definePage("a", { width: 100, height: 100 });
    doc.definePage("b", { width: 100, height: 100 });
    expect(doc.setState({ version: 1, shapes: [rect("loose")] }).unplaced).toBe(1);
    expect(doc.getAllShapes()).toEqual([]);
    expect(saved(doc).map((s) => s.id)).toEqual(["loose"]);
  });

  it("options.pageId still places the marks that name no page", () => {
    const { doc } = makeDoc();
    expect(doc.setState({ version: 1, shapes: [rect("loose")] }, { pageId: 2 }).unplaced).toBe(0);
    expect(doc.pageOf("loose")).toBe("2");
  });

  it("a new load replaces the held marks wholesale", () => {
    const { doc } = makeDoc();
    doc.setState({ version: 1, shapes: [on("lost", "7")] });
    doc.setState({ version: 1, shapes: [on("other", "8")] });
    expect(saved(doc).map((s) => s.id)).toEqual(["other"]);
    doc.setState({ version: 1, shapes: [] });
    expect(saved(doc)).toEqual([]);
  });

  it("a save then a load into a fresh document with the same pages keeps every mark", () => {
    const first = makeDoc().doc;
    first.setState({ version: 1, shapes: [on("a", "1"), on("lost", "7", 5)] });
    const second = makeDoc().doc;
    second.importJSON(first.exportJSON());
    expect(saved(second).map((s) => s.id)).toEqual(["a", "lost"]);
    second.definePage(7, { width: 10, height: 10 });
    expect(second.pageOf("lost")).toBe("7");
  });
});

describe("a save walks every page that holds marks", () => {
  it("a removed page keeps its marks, so a save still writes them, registered pages first", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")], ["2", rect("b")], ["3", rect("c")]]);
    doc.removePage(1);
    expect(saved(doc).map((s) => s.id)).toEqual(["b", "c", "a"]);
    expect(saved(doc).map((s) => s.pageId)).toEqual(["2", "3", "1"]);
    doc.removePage(2, { discardShapes: true });
    expect(saved(doc).map((s) => s.id)).toEqual(["c", "a"]);
  });

  it("the pageId is left out only when exactly one page holds marks or is defined", () => {
    const doc = createAnnotationDocument({ pages: [{ id: "p", width: 10, height: 10 }], warn: () => {} });
    doc.setPageShapes("p", [rect("a")]);
    doc.removePage("p");
    expect(saved(doc)).toEqual([expect.not.objectContaining({ pageId: expect.anything() })]);
    doc.definePage("q", { width: 10, height: 10 });
    expect(saved(doc).map((s) => s.pageId)).toEqual(["p"]);
  });

  it("a load replaces the marks of a removed page too", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")], ["2", rect("b")]]);
    doc.removePage(2);
    doc.setState({ version: 1, shapes: [on("c", "1")] });
    expect(ids(doc.getAllShapes())).toEqual(["c"]);
    expect(saved(doc).map((s) => s.id)).toEqual(["c"]);
  });
});

describe("a load is one set of events", () => {
  it("one change, one stateChange, one shapesChange per page that changed", () => {
    const { doc } = makeDoc();
    const events = record(doc, ["shapesChange", "change", "stateChange", "selectionChange", "historyChange"]);
    doc.setState({ version: 1, shapes: [on("a", "1"), on("b", "2")] });
    expect(events.count("shapesChange")).toBe(2);
    expect(events.count("change")).toBe(1);
    expect(events.count("stateChange")).toBe(1);
    expect(events.count("selectionChange")).toBe(0);
    expect(events.count("historyChange")).toBe(0);
  });

  it("selectionChange fires once, only when the load removed a selected mark", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")], ["2", rect("b")]]);
    doc.select(["a", "b"]);
    const events = record(doc, ["selectionChange", "change"]);
    doc.setState({ version: 1, shapes: [on("a", "1"), on("b", "2", 4)] });
    expect(events.count("selectionChange")).toBe(0);
    doc.setState({ version: 1, shapes: [on("a", "1")] });
    expect(events.count("selectionChange")).toBe(1);
    expect(events.count("change")).toBe(2);
  });

  it("a page listed twice: the last entry for it wins, as if only it was given", () => {
    const { doc } = makeDoc();
    expect(doc.setShapesByPage([["1", [rect("x")]], ["2", [rect("p2")]], ["1", [rect("y", 40)]]])).toBe(true);
    expect(ids(doc.getPageShapes("1"))).toEqual(["y"]);
    expect(ids(doc.getPageShapes("2"))).toEqual(["p2"]);
    // the same with ids of the first entry already on the page
    doc.setShapesByPage([["1", [rect("y", 40), rect("z", 70)]], [1, [rect("w")]]]);
    expect(ids(doc.getPageShapes("1"))).toEqual(["w"]);
    // and one event set: one shapesChange for page 1
    const events = record(doc, ["shapesChange", "change"]);
    doc.setShapesByPage([["1", [rect("q")]], ["1", [rect("r")]]]);
    expect(events.count("shapesChange")).toBe(1);
    expect(events.count("change")).toBe(1);
    expect(ids(doc.getPageShapes("1"))).toEqual(["r"]);
  });

  it("setShapesByPage: pages not listed stay, unless replaceUnlisted empties them", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")], ["2", rect("b")]]);
    expect(doc.setShapesByPage([["1", [rect("a2")]]])).toBe(true);
    expect(ids(doc.getAllShapes())).toEqual(["a2", "b"]);
    const events = record(doc, ["shapesChange", "change"]);
    expect(doc.setShapesByPage([["1", [rect("a2")]]], { replaceUnlisted: true })).toBe(true);
    expect(ids(doc.getAllShapes())).toEqual(["a2"]);
    expect(events.count("shapesChange")).toBe(1);
    expect(events.count("change")).toBe(1);
    events.clear();
    expect(doc.setShapesByPage([["1", [rect("a2")]]], { replaceUnlisted: true })).toBe(false);
    expect(events.log).toEqual([]);
  });
});
