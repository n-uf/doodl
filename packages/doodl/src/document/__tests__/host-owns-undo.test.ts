/**
 * `history: false`: a document for a host that keeps its own undo (i1283).
 *
 * One property per ruled rule, over seeded random sequences of gestures,
 * commits, transactions, host syncs, selection changes and commands:
 * - no record: `historyState()` stays empty and no history event fires;
 * - nothing else changes: without undo and redo, the marks and every event are
 *   the same with `history: false` and without it;
 * - unreachable: every member that touches the history answers as an empty
 *   history does, changes nothing and never throws, in any order, after any acts;
 * - off means empty: a document made again with `history: false` from the marks
 *   of one that has entries restores nothing;
 * - the default: without the option the history records and undo restores.
 * The keys (the input module, engine stage 5) get their own test file when that stage lands.
 */

import { describe, expect, it } from "vitest";
import { type AnnotationDocument, documentKeepsHistory } from "../annotation-document";
import type { AnnotationDocumentOptions, DocumentEventName, DocumentHistoryState } from "../types";
import { makeDoc, rect, record } from "./helpers";

const SEEDS = 40;
const STEPS = 60;

/** A small seeded generator (mulberry32), so a failing seed can be run again. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const EMPTY: DocumentHistoryState = {
  canUndo: false,
  canRedo: false,
  undoLabel: null,
  redoLabel: null,
  undoPageIds: [],
  redoPageIds: [],
};

const PAGES = ["1", "2", "3"] as const;

/** Every event that is not about the history. */
const NON_HISTORY_EVENTS: DocumentEventName[] = [
  "shapesChange",
  "change",
  "selectionChange",
  "toolChange",
  "styleChange",
  "readOnlyChange",
  "activePageChange",
  "gestureChange",
  "gesturePreview",
  "locate",
];

/**
 * One act that is not undo or redo, drawn from `next`. Ids come from the
 * document's own marks, so the same draws give the same acts on two documents
 * that hold the same marks.
 */
function act(doc: AnnotationDocument, next: () => number, clock: { t: number }, n: number): void {
  const pick = <T,>(list: readonly T[]): T | undefined => list[Math.floor(next() * list.length)];
  const page = pick(PAGES) ?? "1";
  const existing = doc.getAllShapes();
  const some = pick(existing);
  const x = Math.floor(next() * 60);
  const y = Math.floor(next() * 150);
  clock.t += Math.floor(next() * 1200);
  switch (Math.floor(next() * 14)) {
    case 0: {
      // a drawing gesture, committed
      const g = doc.beginGesture(page, { kind: "draw" });
      g?.setPreview([rect(`g${n}`, x, y, 10, 10)]);
      g?.setPreview([rect(`g${n}`, x, y, 20, 15)]);
      g?.commit();
      return;
    }
    case 1: {
      // a gesture cancelled
      const g = doc.beginGesture(page, { kind: "draw" });
      g?.setPreview([rect(`c${n}`, x, y)]);
      g?.cancel();
      return;
    }
    case 2: {
      // a move gesture of an existing mark, keeping the selection
      if (!some) return;
      const g = doc.beginGesture(some.pageId, { kind: "move" });
      g?.setPreview([{ ...some, x: x, y: y } as typeof some]);
      g?.commit({ select: "keep" });
      return;
    }
    case 3:
      doc.transact("Add", (b) => b.add(page, rect(`t${n}`, x, y)));
      return;
    case 4:
      if (some) doc.transact("Update", (b) => b.update({ ...some, x } as typeof some));
      return;
    case 5:
      if (some) doc.transact("Remove", (b) => b.remove(some.id, some.pageId));
      return;
    case 6:
      doc.transact("Quiet", (b) => b.add(page, rect(`q${n}`, x, y)), { history: false });
      return;
    case 7:
      doc.setPageShapes(page, [...doc.getPageShapes(page), rect(`s${n}`, x, y)], {
        history: next() < 0.5,
      });
      return;
    case 8:
      if (some) doc.select([some.id], { mode: next() < 0.5 ? "replace" : "toggle", origin: "user" });
      return;
    case 9:
      doc.click(some && next() < 0.7 ? { kind: "shape", id: some.id } : { kind: "gap" }, {
        shift: next() < 0.3,
      });
      return;
    case 10:
      doc.command(next() < 0.5 ? "delete" : "escape");
      return;
    case 11:
      doc.command("selectAll");
      return;
    case 12:
      doc.command({ nudge: [Math.floor(next() * 3) - 1, Math.floor(next() * 3) - 1] });
      return;
    case 13:
      doc.setActivePage(page);
      return;
  }
}

function makeWith(history: AnnotationDocumentOptions["history"]) {
  return history === undefined ? makeDoc() : makeDoc({ history });
}

describe("history: false — no record", () => {
  it("for random gestures, commits, syncs and commands, historyState stays empty and no history event fires", () => {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const { doc, clock } = makeWith(false);
      const events = record(doc, ["historyChange", "historyApplied"]);
      const next = rng(seed);
      for (let n = 0; n < STEPS; n++) {
        act(doc, next, clock, n);
        expect(doc.historyState(), `seed ${seed} step ${n}: no entry recorded`).toEqual(EMPTY);
        expect(doc.undoCount + doc.redoCount, `seed ${seed} step ${n}: no entry recorded`).toBe(0);
      }
      expect(events.count("historyChange"), `seed ${seed}: historyChange never fires`).toBe(0);
      expect(events.count("historyApplied"), `seed ${seed}: historyApplied never fires`).toBe(0);
    }
  });
});

describe("history: false — nothing else changes", () => {
  it("without undo and redo, the marks and every event are the same as with a history", () => {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const kept = makeWith(undefined);
      const off = makeWith(false);
      const keptLog = record(kept.doc, NON_HISTORY_EVENTS);
      const offLog = record(off.doc, NON_HISTORY_EVENTS);
      const a = rng(seed);
      const b = rng(seed);
      for (let n = 0; n < STEPS; n++) {
        act(kept.doc, a, kept.clock, n);
        act(off.doc, b, off.clock, n);
        expect(off.doc.getAllShapes(), `seed ${seed} step ${n}: same marks with history off`).toEqual(
          kept.doc.getAllShapes()
        );
        expect(off.doc.getSelection().ids, `seed ${seed} step ${n}: same selection with history off`).toEqual(
          kept.doc.getSelection().ids
        );
      }
      expect(JSON.stringify(offLog.log), `seed ${seed}: same events with history off`).toBe(
        JSON.stringify(keptLog.log)
      );
    }
  });
});

describe("history: false — unreachable", () => {
  /** Every public member that touches the history, as one call each. */
  const MEMBERS: [string, (doc: AnnotationDocument, lastTx: number) => unknown, unknown][] = [
    ["undo()", (d) => d.undo(), false],
    ["redo()", (d) => d.redo(), false],
    ["undo(page)", (d) => d.undo("2"), false],
    ["redo(page)", (d) => d.redo(2), false],
    ['command("undo")', (d) => d.command("undo"), false],
    ['command("redo")', (d) => d.command("redo"), false],
    ["command({ undo })", (d) => d.command({ undo: "1" }), false],
    ["command({ redo })", (d) => d.command({ redo: 1 }), false],
    ["canUndo()", (d) => d.canUndo(), false],
    ["canRedo()", (d) => d.canRedo("3"), false],
    ["undoCount", (d) => d.undoCount, 0],
    ["redoCount", (d) => d.redoCount, 0],
    ["historyState()", (d) => d.historyState(), EMPTY],
    ["clearHistory()", (d) => d.clearHistory(), undefined],
    [
      "amendTransaction(id, patch)",
      (d, id) => d.amendTransaction(id, { add: [{ pageId: "1", shape: rect("amended") }] }),
      false,
    ],
    [
      "amendTransaction(id, fn)",
      (d, id) => d.amendTransaction(id, (b) => b.add("2", rect("amended2"))),
      false,
    ],
  ];

  it("every member answers as an empty history, changes nothing and never throws, in any order, after any acts", () => {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const { doc, clock } = makeWith(false);
      const events = record(doc, ["historyChange", "historyApplied", "shapesChange"]);
      const next = rng(seed);
      let lastTx = 0;
      doc.on("change", (e) => {
        if (e.transactionId !== null) lastTx = e.transactionId;
      });
      for (let n = 0; n < STEPS; n++) {
        act(doc, next, clock, n);
        const before = JSON.stringify(doc.getAllShapes());
        const selection = doc.getSelection().ids;
        const changes = events.count("shapesChange");
        for (let k = 0; k < 3; k++) {
          const [name, call, empty] = MEMBERS[Math.floor(next() * MEMBERS.length)]!;
          let answer: unknown;
          expect(() => {
            answer = call(doc, lastTx);
          }, `seed ${seed} step ${n}: ${name} never throws`).not.toThrow();
          expect(answer, `seed ${seed} step ${n}: ${name} answers as an empty history`).toEqual(empty);
        }
        expect(JSON.stringify(doc.getAllShapes()), `seed ${seed} step ${n}: undo restores nothing`).toBe(before);
        expect(doc.getSelection().ids, `seed ${seed} step ${n}: undo restores nothing`).toEqual(selection);
        expect(events.count("shapesChange"), `seed ${seed} step ${n}: undo restores nothing`).toBe(changes);
      }
      expect(events.count("historyChange") + events.count("historyApplied"), `seed ${seed}: no history event`).toBe(0);
    }
  });

  it("amendTransaction from a shapesChange listener of a person's commit is refused and changes nothing", () => {
    const { doc } = makeWith(false);
    const answers: boolean[] = [];
    doc.on("shapesChange", (_page, _shapes, meta) => {
      if (meta.origin === "user" && meta.transactionId !== null) {
        answers.push(doc.amendTransaction(meta.transactionId, { add: [{ pageId: "2", shape: rect("linked") }] }));
      }
    });
    const tx = doc.transact("Add", (b) => b.add("1", rect("a")));
    expect(tx?.id, "a transaction still gets its id").toBeGreaterThan(0);
    expect(answers, "amendTransaction answers as an empty history").toEqual([false]);
    expect(doc.getShape("linked"), "amendTransaction changes nothing").toBeUndefined();
  });
});

describe("history: false — off means empty", () => {
  it("a document made again with history: false from the marks of one with entries restores nothing", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const { doc: kept, clock } = makeWith(undefined);
      const next = rng(seed);
      for (let n = 0; n < STEPS; n++) act(kept, next, clock, n);
      kept.transact("Last", (b) => b.add("1", rect("last")));
      expect(kept.canUndo(), "the first document has entries").toBe(true);

      const { doc: again } = makeDoc({
        history: false,
        initialShapes: PAGES.map((p) => [p, kept.getPageShapes(p)] as const),
      });
      const before = JSON.stringify(again.getAllShapes());
      expect(again.undo(), `seed ${seed}: entries never survive into a document made with history: false`).toBe(
        false
      );
      expect(again.command("undo"), `seed ${seed}: entries never survive into a document made with history: false`).toBe(
        false
      );
      expect(JSON.stringify(again.getAllShapes()), `seed ${seed}: entries never survive into a document made with history: false`).toBe(
        before
      );
      expect(again.historyState(), `seed ${seed}: entries never survive into a document made with history: false`).toEqual(
        EMPTY
      );
    }
  });
});

describe("history left out — the default", () => {
  it("records each commit and undo restores it, as before", () => {
    for (const history of [undefined, {}, { maxEntries: 0 }] as const) {
      const { doc } = makeWith(history);
      const events = record(doc, ["historyChange"]);
      doc.transact("Add", (b) => b.add("1", rect("a")));
      expect(doc.canUndo(), `default history: ${JSON.stringify(history)} records`).toBe(true);
      expect(events.count("historyChange"), `default history: ${JSON.stringify(history)} records`).toBe(1);
      expect(doc.undo(), `default history: ${JSON.stringify(history)} undo restores`).toBe(true);
      expect(doc.getShape("a"), `default history: ${JSON.stringify(history)} undo restores`).toBeUndefined();
    }
  });
});

describe("documentKeepsHistory: what the key binder (engine stage 5) reads", () => {
  it("is false only for a document made with history: false", () => {
    expect(documentKeepsHistory(makeWith(false).doc)).toBe(false);
    for (const history of [undefined, {}, { maxEntries: 0 }] as const) {
      expect(documentKeepsHistory(makeWith(history).doc)).toBe(true);
    }
  });
});
