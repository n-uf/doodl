/**
 * The document's events, as the council ruled them (engine stage 0b; n-uf/doodl#95, section 14 items 2, 3 and 9).
 *
 * One written event order for every committed change (a transaction, an undo, a redo, a host sync): the change is
 * applied and recorded first, then `shapesChange` (once per page), `change` (what the facade maps to `stateChange`),
 * `selectionChange` (only if the selection changed), `historyChange` (only if the history state changed). Inside any
 * handler the document already shows the new state: shapes, selection, `canUndo()`.
 * The document emits in this order today; these tests write it down so stage 2 keeps it and stage 6 can map it.
 *
 * Listeners are isolated (item 9): each is called on its own; an error is re-thrown asynchronously (`reportError`,
 * or `queueMicrotask` where that is missing); nothing is thrown to the caller and no other listener or event is
 * skipped. Today the first error is rethrown to the caller after all the events: `listener-errors.test.ts` (its
 * tests marked TODAY retire at stage 2). The ruled test below is a `test.fails` until stage 2 flips it.
 * See facade-parity/RULED.md.
 */

import { describe, expect, it, vi } from "vitest";
import { addMarks, ids, makeDoc, rect, record } from "./helpers";

type Doc = ReturnType<typeof makeDoc>["doc"];
type Snapshot = { ids: string[]; selection: string[]; canUndo: boolean; canRedo: boolean };

const snapshot = (doc: Doc): Snapshot => ({
  ids: ids(doc.getAllShapes()),
  selection: doc.getSelection().ids,
  canUndo: doc.canUndo(),
  canRedo: doc.canRedo(),
});

/** Handlers on every change event; what each saw and what was there at the end */
function observe(doc: Doc, act: () => void): { seen: Array<[string, Snapshot]>; final: Snapshot } {
  const seen: Array<[string, Snapshot]> = [];
  const off = (["shapesChange", "change", "selectionChange", "historyChange"] as const).map((name) =>
    doc.on(name, (() => seen.push([name, snapshot(doc)])) as never)
  );
  act();
  for (const stop of off) stop();
  return { seen, final: snapshot(doc) };
}

describe("the event order of a committed change", () => {
  it("a transaction: shapesChange per page, change, selectionChange, historyChange", () => {
    const { doc } = makeDoc();
    const events = record(doc, ["shapesChange", "change", "selectionChange", "historyChange"]);
    doc.transact("Add", (b) => {
      b.add("1", rect("a"));
      b.add("2", rect("b"));
      b.select(["a"]);
    });
    expect(events.log.map((e) => e[0])).toEqual(["shapesChange", "shapesChange", "change", "selectionChange", "historyChange"]);
  });

  it("an undo and a redo have the same order; the selection of the step comes back with it", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")]]);
    doc.select(["a"]);
    doc.deleteSelected();
    const events = record(doc, ["shapesChange", "change", "selectionChange", "historyChange"]);
    doc.undo();
    expect(events.log.map((e) => e[0])).toEqual(["shapesChange", "change", "selectionChange", "historyChange"]);
    expect(doc.getSelection().ids).toEqual(["a"]);
    events.clear();
    doc.redo();
    expect(events.log.map((e) => e[0])).toEqual(["shapesChange", "change", "selectionChange", "historyChange"]);
  });

  it("no selectionChange when the selection is the same before and after", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")]]);
    const events = record(doc, ["shapesChange", "change", "selectionChange", "historyChange"]);
    doc.undo(); // the add had no selection change
    expect(events.log.map((e) => e[0])).toEqual(["shapesChange", "change", "historyChange"]);
  });

  it("a host sync (setPageShapes): shapesChange, change, and no historyChange", () => {
    const { doc } = makeDoc();
    const events = record(doc, ["shapesChange", "change", "selectionChange", "historyChange"]);
    doc.setPageShapes("1", [rect("host")]);
    expect(events.log.map((e) => e[0])).toEqual(["shapesChange", "change"]);
  });
});

describe("inside any handler the document already shows the new state", () => {
  it("after a transaction, an undo and a redo, every handler sees the final shapes, selection and canUndo()", () => {
    const { doc } = makeDoc();
    for (const [label, act] of [
      ["transact", () => doc.transact("Add", (b) => { b.add("1", rect("a")); b.add("2", rect("b")); b.select(["a"]); })],
      ["undo", () => doc.undo()],
      ["redo", () => doc.redo()],
    ] as const) {
      const { seen, final } = observe(doc, act);
      expect(seen.length, label).toBeGreaterThan(0);
      for (const [name, state] of seen) expect(state, `${label}: ${name}`).toEqual(final);
    }
  });
});

describe("listeners are isolated", () => {
  it.fails("a throwing listener throws nothing to the caller, skips no other listener or event, and its error is re-thrown asynchronously (flips at stage 2)", async () => {
    const reported: unknown[] = [];
    vi.stubGlobal("reportError", (error: unknown) => reported.push(error));
    try {
      const { doc } = makeDoc();
      const events = record(doc, ["shapesChange", "change", "selectionChange", "historyChange"]);
      const first = new Error("first");
      const second = new Error("second");
      doc.on("shapesChange", () => {
        throw first;
      });
      let laterRan = 0;
      doc.on("shapesChange", () => {
        laterRan++;
      });
      doc.on("change", () => {
        throw second;
      });

      expect(() =>
        doc.transact("Add", (b) => {
          b.add("1", rect("a"));
          b.add("2", rect("b"));
          b.select(["a"]);
        })
      ).not.toThrow();
      expect(laterRan).toBe(2); // both pages reached the second listener
      expect(events.count("shapesChange")).toBe(2);
      expect(events.count("change")).toBe(1);
      expect(events.count("selectionChange")).toBe(1);
      expect(events.count("historyChange")).toBe(1);
      expect(doc.getAllShapes()).toHaveLength(2);
      expect(doc.canUndo()).toBe(true);

      await new Promise((resolve) => setTimeout(resolve, 0));
      // each error once (the first listener threw on each of the two pages)
      expect(reported).toEqual([first, first, second]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.fails("a throwing undo listener throws nothing to the caller and still emits historyChange and historyApplied (flips at stage 2)", () => {
    vi.stubGlobal("reportError", () => undefined);
    try {
      const { doc } = makeDoc();
      addMarks(doc, [["1", rect("a")]]);
      const events = record(doc, ["historyChange", "historyApplied"]);
      doc.on("shapesChange", () => {
        throw new Error("boom");
      });
      expect(() => doc.undo()).not.toThrow();
      expect(events.count("historyChange")).toBe(1);
      expect(events.count("historyApplied")).toBe(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
