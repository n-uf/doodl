/**
 * The written event order of the document (see `DocumentEvents`): the change is applied
 * and recorded first, then shapesChange, change, stateChange, selectionChange,
 * historyChange (and historyApplied for undo and redo). Inside any handler the state
 * already shows the change. Plus the rules of when selectionChange and historyChange fire.
 */

import { describe, expect, it } from "vitest";
import type { RectShape } from "../../shapes/rect/types";
import type { AnnotationDocument } from "../annotation-document";
import type { DocumentEventName } from "../types";
import { addMarks, ids, makeDoc, rect, record } from "./helpers";

const ORDERED: DocumentEventName[] = [
  "shapesChange",
  "change",
  "stateChange",
  "selectionChange",
  "historyChange",
  "historyApplied",
];

/** What a handler sees of the document, taken at the moment it runs. */
interface Seen {
  event: string;
  ids: string[];
  selection: string[];
  canUndo: boolean;
  canRedo: boolean;
  stateIds: string[];
}

function observe(doc: AnnotationDocument) {
  const seen: Seen[] = [];
  for (const event of ORDERED) {
    doc.on(event, (() => {
      seen.push({
        event,
        ids: ids(doc.getAllShapes()),
        selection: [...doc.getSelection().ids],
        canUndo: doc.canUndo(),
        canRedo: doc.canRedo(),
        stateIds: doc.getState({ pageIds: true }).shapes.map((s) => s.id),
      });
    }) as never);
  }
  return {
    seen,
    order: () => seen.map((s) => s.event),
    clear: () => {
      seen.length = 0;
    },
  };
}

describe("the order of the events of one change", () => {
  it("a transaction: shapesChange per page, change, stateChange, selectionChange, historyChange", () => {
    const { doc } = makeDoc();
    const o = observe(doc);
    doc.transact("Add", (b) => {
      b.add("1", rect("a"));
      b.add("2", rect("b"));
      b.select(["a"]);
    });
    expect(o.order()).toEqual([
      "shapesChange",
      "shapesChange",
      "change",
      "stateChange",
      "selectionChange",
      "historyChange",
    ]);
    // every handler already sees both marks, the selection and the entry
    for (const s of o.seen) {
      expect(s.ids.sort()).toEqual(["a", "b"]);
      expect(s.selection).toEqual(["a"]);
      expect(s.canUndo).toBe(true);
      expect(s.stateIds.sort()).toEqual(["a", "b"]);
    }
  });

  it("undo: the marks are put back before any event, historyChange comes after shapesChange", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")]]);
    doc.select(["a"]);
    const o = observe(doc);
    expect(doc.undo()).toBe(true);
    expect(o.order()).toEqual([
      "shapesChange",
      "change",
      "stateChange",
      "selectionChange",
      "historyChange",
      "historyApplied",
    ]);
    for (const s of o.seen) {
      expect(s.ids).toEqual([]);
      expect(s.stateIds).toEqual([]);
      // the entry is on the redo stack already: canUndo and canRedo show the new state
      expect(s.canUndo).toBe(false);
      expect(s.canRedo).toBe(true);
      expect(s.selection).toEqual([]);
    }
  });

  it("redo: the same, the other way", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")]]);
    doc.undo();
    const o = observe(doc);
    expect(doc.redo()).toBe(true);
    expect(o.order()).toEqual([
      "shapesChange",
      "change",
      "stateChange",
      "historyChange",
      "historyApplied",
    ]);
    for (const s of o.seen) {
      expect(s.ids).toEqual(["a"]);
      expect(s.stateIds).toEqual(["a"]);
      expect(s.canUndo).toBe(true);
      expect(s.canRedo).toBe(false);
    }
  });

  it("a gesture commit, a command and an amend follow the same order", () => {
    const { doc } = makeDoc();
    const o = observe(doc);
    const g = doc.beginGesture("1", { kind: "draw" })!;
    g.setPreview([rect("g")]);
    o.clear();
    let lastTx: number | null = null;
    doc.on("shapesChange", (_p, _s, meta) => {
      lastTx = meta.transactionId;
    });
    g.commit();
    expect(o.order()).toEqual(["shapesChange", "change", "stateChange", "selectionChange", "historyChange"]);
    for (const s of o.seen) expect(s.ids).toEqual(["g"]);

    o.clear();
    expect(doc.command("delete")).toBe(true);
    expect(o.order()).toEqual(["shapesChange", "change", "stateChange", "selectionChange", "historyChange"]);
    for (const s of o.seen) expect(s.ids).toEqual([]);

    // amend the latest entry (the delete)
    o.clear();
    expect(doc.amendTransaction(lastTx!, (b) => b.add("2", rect("d")))).toBe(true);
    expect(o.order().slice(0, 3)).toEqual(["shapesChange", "change", "stateChange"]);
    expect(o.order().at(-1)).toBe("historyChange");
    for (const s of o.seen) expect(s.ids).toEqual(["d"]);
  });

  it("a host sync follows the order and fires no historyChange", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")]]);
    doc.select(["a"]);
    const o = observe(doc);
    expect(doc.setPageShapes("1", [rect("b")])).toBe(true);
    // "a" is gone, so the selection changed too
    expect(o.order()).toEqual(["shapesChange", "change", "stateChange", "selectionChange"]);
    for (const s of o.seen) {
      expect(s.ids).toEqual(["b"]);
      expect(s.selection).toEqual([]);
    }
  });

  it("a load follows the order, once per page that changed, and fires no historyChange", () => {
    const { doc } = makeDoc();
    const o = observe(doc);
    const json = JSON.stringify({
      version: 1,
      shapes: [{ ...rect("a"), pageId: "1" }, { ...rect("b"), pageId: "2" }],
    });
    doc.importJSON(json);
    expect(o.order()).toEqual([
      "shapesChange",
      "change",
      "stateChange",
      "shapesChange",
      "change",
      "stateChange",
    ]);
    expect(o.order()).not.toContain("historyChange");
  });
});

describe("selectionChange fires only when the ordered list of selected ids differs", () => {
  it("not for the same ids in the same order, however it is asked", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")], ["1", rect("b")]]);
    doc.select(["a", "b"]);
    const events = record(doc, ["selectionChange"]);
    doc.select(["a", "b"]);
    doc.select(["a", "b"], { mode: "add" });
    expect(events.count("selectionChange")).toBe(0);
    // a transaction that re-selects what is selected
    doc.transact("Nothing", (b) => b.select(["a", "b"]));
    expect(events.count("selectionChange")).toBe(0);
  });

  it("the same ids in another order are a change", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")], ["1", rect("b")]]);
    doc.select(["a", "b"]);
    const events = record(doc, ["selectionChange"]);
    doc.select(["b", "a"]);
    expect(events.count("selectionChange")).toBe(1);
    expect(doc.getSelection().ids).toEqual(["b", "a"]);
  });

  it("an undo or a sync that leaves the selection as it was fires none", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")], ["1", rect("b")]]);
    doc.select(["a"]);
    doc.transact("Move b", (t) => t.update({ ...(doc.getShape("b") as RectShape), x: 50 } as RectShape));
    const events = record(doc, ["selectionChange"]);
    doc.undo();
    doc.redo();
    expect(doc.getSelection().ids).toEqual(["a"]);
    expect(events.count("selectionChange")).toBe(0);
    doc.setPageShapes("1", doc.getPageShapes("1").map((s) => (s.id === "b" ? { ...s, x: 60 } : s)) as RectShape[]);
    expect(events.count("selectionChange")).toBe(0);
  });
});

describe("historyChange fires whenever the history changed", () => {
  it("for every entry, not only when canUndo flips: a second draw in a row fires it", () => {
    const { doc } = makeDoc();
    const events = record(doc, ["historyChange"]);
    addMarks(doc, [["1", rect("a")]]);
    expect(events.count("historyChange")).toBe(1);
    addMarks(doc, [["1", rect("b")]]);
    expect(events.count("historyChange")).toBe(2);
  });

  it("for an entry coalesced into the last (a nudge burst)", () => {
    const { doc, clock } = makeDoc();
    addMarks(doc, [["1", rect("a", 10)]]);
    doc.select(["a"]);
    const events = record(doc, ["historyChange"]);
    doc.command({ nudge: [1, 0] });
    clock.t += 10;
    doc.command({ nudge: [1, 0] });
    expect(doc.undoCount).toBe(2);
    expect(events.count("historyChange")).toBe(2);
  });

  it("for an entry that drops the oldest at the size limit", () => {
    const { doc } = makeDoc({ history: { maxEntries: 2 } });
    addMarks(doc, [["1", rect("a")], ["1", rect("b")]]);
    const events = record(doc, ["historyChange"]);
    addMarks(doc, [["1", rect("c")]]);
    expect(doc.undoCount).toBe(2);
    expect(events.count("historyChange")).toBe(1);
  });

  it("for undo, redo and a clear; not for clearing an empty history", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")]]);
    const events = record(doc, ["historyChange"]);
    doc.undo();
    doc.redo();
    expect(events.count("historyChange")).toBe(2);
    doc.clearHistory();
    expect(events.count("historyChange")).toBe(3);
    doc.clearHistory();
    expect(events.count("historyChange")).toBe(3);
  });

  it("not for a host sync or a load, and for neither when nothing changes", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")]]);
    const events = record(doc, ["historyChange", "shapesChange", "change", "stateChange", "selectionChange"]);
    doc.setPageShapes("1", [rect("a"), rect("b")]);
    expect(events.count("historyChange")).toBe(0);
    expect(events.count("shapesChange")).toBe(1);
    // structurally equal: nothing at all
    events.clear();
    expect(doc.setPageShapes("1", [rect("a"), rect("b")])).toBe(false);
    expect(doc.importJSON(doc.exportJSON()).unplaced).toBe(0);
    expect(events.log).toEqual([]);
  });
});

describe("where a redone add and an undone removal put the mark back", () => {
  it("undo of a removal restores the index the patch recorded", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")], ["1", rect("b")], ["1", rect("c")]]);
    doc.transact("Remove b", (t) => t.remove("b"));
    expect(ids(doc.getPageShapes("1"))).toEqual(["a", "c"]);
    doc.undo();
    expect(ids(doc.getPageShapes("1"))).toEqual(["a", "b", "c"]);
  });

  it("an index past the end of the list is clamped to its length", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")], ["1", rect("b")], ["1", rect("c")]]);
    doc.transact("Remove c", (t) => t.remove("c")); // c was at index 2
    // the host shortens the list meanwhile
    doc.setPageShapes("1", [rect("a")]);
    doc.undo();
    expect(ids(doc.getPageShapes("1"))).toEqual(["a", "c"]);
  });

  it("redo of an add puts the mark back at its recorded index, clamped the same way", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")], ["1", rect("b")]]);
    doc.undo(); // takes b away; b was at index 1
    doc.setPageShapes("1", []);
    doc.redo();
    expect(ids(doc.getPageShapes("1"))).toEqual(["b"]);

    // in the middle: [a, c], undo of "add b" at index 1 then redo
    const second = makeDoc();
    const d = second.doc;
    addMarks(d, [["1", rect("a")], ["1", rect("c")]]);
    d.transact("Insert", (t) => t.add("1", rect("z")));
    d.undo();
    d.redo();
    expect(ids(d.getPageShapes("1"))).toEqual(["a", "c", "z"]);
  });

  it("an untracked add is not in the history: it stays through any undo and redo", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")]]);
    const entries = doc.undoCount;
    doc.transact("Backdrop", (t) => t.add("1", rect("bg", 0, 0, 50, 50, { behavior: "anchored" })));
    // anchored marks are not tracked: no entry
    expect(doc.undoCount).toBe(entries);
    addMarks(doc, [["1", rect("b")]]);
    doc.undo();
    doc.undo();
    expect(ids(doc.getPageShapes("1")).sort()).toEqual(["bg"]);
    doc.redo();
    doc.redo();
    expect(ids(doc.getPageShapes("1")).sort()).toEqual(["a", "b", "bg"]);
  });
});

describe("command(\"escape\") is unscoped", () => {
  it("cancels a gesture if one runs, otherwise clears the selection, wherever it is called from", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")]]);
    doc.select(["a"]);
    const g = doc.beginGesture("1", { kind: "move" })!;
    expect(doc.command("escape")).toBe(true);
    expect(g.active).toBe(false);
    expect(doc.getSelection().ids).toEqual(["a"]);
    expect(doc.command("escape")).toBe(true);
    expect(doc.getSelection().ids).toEqual([]);
    expect(doc.command("escape")).toBe(false);
  });
});
