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
  selection: [...doc.getSelection().ids],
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

describe("historyChange fires whenever the history changed; host syncs fire nothing when equal (section 15 items 1 and 2)", () => {
  it("a second transaction in a row fires historyChange again, although canUndo does not flip", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")]]);
    const events = record(doc, ["shapesChange", "change", "selectionChange", "historyChange"]);
    doc.transact("Add", (b) => b.add("1", rect("b", 40)));
    expect(events.log.map((e) => e[0])).toEqual(["shapesChange", "change", "historyChange"]);
  });

  it("an entry dropped at the size limit and a coalesced entry fire it too", () => {
    const { doc } = makeDoc({ history: { maxEntries: 2 } });
    addMarks(doc, [["1", rect("a")], ["1", rect("b", 40)]]);
    const events = record(doc, ["historyChange"]);
    doc.transact("Add", (b) => b.add("1", rect("c", 70))); // the oldest entry is dropped: still 2 entries
    expect(events.count("historyChange")).toBe(1);

    const other = makeDoc();
    addMarks(other.doc, [["1", rect("n", 10)]]);
    other.doc.select(["n"]);
    other.doc.command({ nudge: [1, 0] });
    const nudges = record(other.doc, ["historyChange"]);
    other.clock.t += 50;
    other.doc.command({ nudge: [1, 0] }); // merged into the previous entry
    expect(nudges.count("historyChange")).toBe(1);
  });

  it("a structurally equal host sync fires nothing, and a host sync records no history", () => {
    const { doc } = makeDoc();
    doc.setPageShapes("1", [rect("a"), rect("b")]);
    const events = record(doc, ["shapesChange", "change", "selectionChange", "historyChange"]);
    expect(doc.setPageShapes("1", [rect("a"), rect("b")])).toBe(false);
    expect(events.log).toEqual([]);
    doc.setPageShapes("1", [rect("a")]);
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

describe("undo and redo put a mark back at the index its patch recorded, clamped to the list (section 15 item 4)", () => {
  it("a redone add and an undone removal; an untracked mark stays where it is", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")], ["1", rect("b", 40)]]); // "b" recorded at index 1
    doc.setPageShapes("1", [...doc.getPageShapes("1"), rect("host", 70)]); // a host edit, no step
    doc.undo(); // the add of "b"
    expect(ids(doc.getPageShapes("1"))).toEqual(["a", "host"]);
    doc.redo();
    expect(ids(doc.getPageShapes("1"))).toEqual(["a", "b", "host"]);

    doc.setPageShapes("1", [...doc.getPageShapes("1"), rect("bd", 90, 10, 5, 5, { behavior: "backdrop" })]);
    doc.undo();
    doc.redo();
    expect(ids(doc.getPageShapes("1"))).toEqual(["a", "b", "host", "bd"]);

    // clamped: the recorded index is past the end of what is left
    doc.select(["host"]);
    doc.deleteSelected(); // "host" recorded at index 2
    doc.setPageShapes("1", [rect("a")]);
    doc.undo();
    expect(ids(doc.getPageShapes("1"))).toEqual(["a", "host"]);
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

  // Section 15 item 6: where `reportError` is missing, each error is re-thrown in its own queueMicrotask. The
  // callbacks are collected so they do not throw into the runner.
  it.fails("with no reportError, every error is re-thrown in its own queueMicrotask (flips at stage 2)", () => {
    // really missing (not set to undefined), so an `in` check and a `typeof` check both see it absent
    const savedReportError = Object.getOwnPropertyDescriptor(globalThis, "reportError");
    delete (globalThis as { reportError?: unknown }).reportError;
    const queued: Array<() => void> = [];
    vi.stubGlobal("queueMicrotask", (callback: () => void) => queued.push(callback));
    try {
      const { doc } = makeDoc();
      const first = new Error("first");
      const second = new Error("second");
      doc.on("shapesChange", () => {
        throw first;
      });
      doc.on("change", () => {
        throw second;
      });
      expect(() => doc.transact("Add", (b) => b.add("1", rect("a")))).not.toThrow();
      expect(doc.getAllShapes()).toHaveLength(1);
      // the engine may queue other work; only what throws is an error being re-thrown
      const thrown = queued.flatMap((callback) => {
        try {
          callback();
          return [];
        } catch (error) {
          return [error];
        }
      });
      expect(thrown).toEqual([first, second]);
    } finally {
      vi.unstubAllGlobals();
      if (savedReportError) Object.defineProperty(globalThis, "reportError", savedReportError);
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
