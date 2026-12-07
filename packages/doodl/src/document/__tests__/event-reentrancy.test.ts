/**
 * A change made from inside a listener is applied at once (the document is always
 * consistent), but its events wait: they fire as their own set, in the order the changes
 * were made, after the set that is running. See `DocumentEvents`.
 */

import { describe, expect, it } from "vitest";
import type { RectShape } from "../../shapes/rect/types";
import { addMarks, collectReportedErrors, ids, makeDoc, rect } from "./helpers";

type Doc = ReturnType<typeof makeDoc>["doc"];

/** Every change event as "name:detail", with what the document showed when it fired. */
function trace(doc: Doc) {
  const log: string[] = [];
  const shown: Array<{ ids: string[]; canUndo: boolean; selection: string[] }> = [];
  const view = () => ({
    ids: ids(doc.getAllShapes()),
    canUndo: doc.canUndo(),
    selection: [...doc.getSelection().ids],
  });
  doc.on("shapesChange", (pid, list) => {
    log.push(`shapesChange:${pid}:${list.map((s) => s.id).join("+")}`);
    shown.push(view());
  });
  doc.on("change", (e) => {
    log.push(`change:${e.origin}`);
    shown.push(view());
  });
  doc.on("selectionChange", (e) => {
    log.push(`selectionChange:${e.ids.join("+")}`);
    shown.push(view());
  });
  doc.on("historyChange", (h) => {
    log.push(`historyChange:${h.canUndo ? "undo" : "no-undo"}`);
    shown.push(view());
  });
  doc.on("historyApplied", (e) => {
    log.push(`historyApplied:${e.kind}`);
    shown.push(view());
  });
  return { log, shown };
}

describe("a change made inside a listener fires its events after the running set", () => {
  it("amendTransaction from shapesChange: the outer set finishes first, then the amend's", () => {
    const { doc } = makeDoc();
    const t = trace(doc);
    let amended = false;
    doc.on("shapesChange", (_pid, _list, meta) => {
      if (amended || meta.origin !== "user") return;
      amended = true;
      expect(doc.amendTransaction(meta.transactionId!, (b) => b.add("1", rect("derived", 50)))).toBe(true);
      // applied at once: the document shows it already, its events have not fired
      expect(ids(doc.getPageShapes("1"))).toEqual(["a", "derived"]);
      expect(t.log).toEqual(["shapesChange:1:a"]);
    });
    doc.transact("Add", (b) => b.add("1", rect("a")), { origin: "user" });
    expect(t.log).toEqual([
      "shapesChange:1:a", "change:user", "historyChange:undo", // the transaction
      "shapesChange:1:a+derived", "change:host", "historyChange:undo", // its amend
    ]);
    // the first handler ran before the amend was made; every handler after it saw the marks of both
    expect(t.shown[0]?.ids).toEqual(["a"]);
    for (const s of t.shown.slice(1)) expect(s.ids).toEqual(["a", "derived"]);
    // one undo takes both
    doc.undo();
    expect(doc.getAllShapes()).toEqual([]);
  });

  it("undo from historyChange: the undo's events come after, and every handler sees the final state", () => {
    const { doc } = makeDoc();
    let done = false;
    doc.on("historyChange", () => {
      if (done) return;
      done = true;
      expect(doc.undo()).toBe(true);
    });
    const t = trace(doc); // its handlers come after the one that undoes
    doc.transact("Add", (b) => b.add("1", rect("a")));
    expect(t.log).toEqual([
      "shapesChange:1:a", "change:user", "historyChange:undo", // the transaction
      "shapesChange:1:", "change:undo", "historyChange:no-undo", "historyApplied:undo", // the undo
    ]);
    // the first two handlers ran before the undo was made; every handler after it sees the
    // mark undone, in the transaction's own historyChange (the payload is its state then) and
    // in the undo's events
    expect(t.shown.slice(0, 2).map((s) => s.ids)).toEqual([["a"], ["a"]]);
    for (const s of t.shown.slice(2)) {
      expect(s.ids).toEqual([]);
      expect(s.canUndo).toBe(false);
    }
    expect(doc.canRedo()).toBe(true);
  });

  it("what an event carries is read at its change: the payload of the first set does not show the second", () => {
    const { doc } = makeDoc();
    const lists: string[][] = [];
    const sizes: number[] = [];
    let done = false;
    doc.on("change", () => {
      if (done) return;
      done = true;
      doc.transact("More", (b) => b.add("1", rect("b", 40)));
    });
    doc.on("shapesChange", (_pid, list) => lists.push(list.map((s) => s.id)));
    doc.on("stateChange", (s) => sizes.push(s.shapes.length));
    doc.transact("Add", (b) => b.add("1", rect("a")));
    expect(lists).toEqual([["a"], ["a", "b"]]);
    expect(sizes).toEqual([1, 2]);
  });

  it("a select from a shapesChange listener fires selectionChange after the set, once", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")]]);
    const t = trace(doc);
    doc.on("shapesChange", () => {
      doc.select(["a"], { origin: "host" });
    });
    doc.transact("Move", (b) => b.update({ ...(b.get("a") as RectShape), x: 30 } as RectShape));
    expect(t.log).toEqual([
      "shapesChange:1:a", "change:user", "historyChange:undo",
      "selectionChange:a",
    ]);
  });

  it("changes made in a queued set are queued too, in the order they were made", () => {
    const { doc } = makeDoc();
    const t = trace(doc);
    const chain = ["b", "c"];
    doc.on("change", () => {
      const next = chain.shift();
      if (next) doc.transact("Add", (b) => b.add("1", rect(next, 40)));
    });
    doc.transact("Add", (b) => b.add("1", rect("a")));
    expect(t.log.filter((e) => e.startsWith("shapesChange"))).toEqual([
      "shapesChange:1:a",
      "shapesChange:1:a+b",
      "shapesChange:1:a+b+c",
    ]);
    expect(ids(doc.getPageShapes("1"))).toEqual(["a", "b", "c"]);
  });

  it("a gesture's end is announced after its commit, and a listener of that end sees the committed marks", () => {
    const { doc } = makeDoc();
    const order: string[] = [];
    let seen: string[] = [];
    doc.on("shapesChange", () => order.push("shapesChange"));
    doc.on("gestureChange", (info, reason) => {
      if (info !== null) return;
      order.push(`gestureChange:${reason}`);
      seen = ids(doc.getAllShapes());
    });
    const g = doc.beginGesture("1", { kind: "draw" })!;
    g.setPreview([rect("fresh", 5, 5, 8, 8)]);
    g.commit();
    expect(order).toEqual(["shapesChange", "gestureChange:commit"]);
    expect(seen).toEqual(["fresh"]);
    expect(doc.gesture).toBeNull();
  });

  it("a throwing listener in a queued set does not stop the queue", () => {
    const reported = collectReportedErrors();
    try {
      const { doc } = makeDoc();
      const t = trace(doc);
      let done = false;
      doc.on("change", () => {
        if (done) return;
        done = true;
        doc.transact("Add", (b) => b.add("1", rect("b", 40)));
      });
      let thrown = 0;
      doc.on("change", () => {
        if (thrown++ === 1) throw new Error("queued");
      });
      doc.transact("Add", (b) => b.add("1", rect("a")));
      expect(t.log.filter((e) => e.startsWith("historyChange"))).toHaveLength(2);
      expect(reported.errors.map((e) => (e as Error).message)).toEqual(["queued"]);
    } finally {
      reported.restore();
    }
  });

  it("the document is usable after a set in which a listener changed it", () => {
    const { doc } = makeDoc();
    doc.on("shapesChange", () => {
      doc.setTool("rect"); // not a change event: fires at once
    });
    doc.transact("Add", (b) => b.add("1", rect("a")));
    const t = trace(doc);
    doc.transact("Add", (b) => b.add("1", rect("b", 40)));
    expect(t.log).toEqual(["shapesChange:1:a+b", "change:user", "historyChange:undo"]);
  });
});
