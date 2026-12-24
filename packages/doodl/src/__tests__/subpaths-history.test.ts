/** `@n-uf/doodl/history` on the real document: steps, joined steps, added ones, and the undo of single pages. */
import * as fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BaseShape, DocumentTransaction, DoodlDocument, HistoryOptions, ShapePatch } from "../contracts";
import { createHistory } from "../entries/history";
import {
  anyTrackedEdit,
  anyUntrackedEdit,
  type BoxDocument,
  box,
  createBoxes,
  idsOn,
  PAGES,
  recordChanges,
  runEdits,
  trackedState,
} from "../kernel/__tests__/harness";

const pages = PAGES.map((id) => ({ id }));
const createDoc = (options: HistoryOptions = {}): BoxDocument => createBoxes({ pages, history: createHistory(options) });
const add = (doc: BoxDocument, id: string, pageId = "p1", coalesceKey?: string) =>
  doc.transact(`Add ${id}`, (tx) => tx.add(pageId, box(id)), { coalesceKey });
const undoAll = (doc: BoxDocument, pageId?: string): number => {
  let count = 0;
  while (doc.undo(pageId)) count++;
  return count;
};

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000, toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

const anyStep = fc.record({
  edits: fc.array(anyTrackedEdit, { minLength: 1, maxLength: 4 }),
  key: fc.constantFrom(undefined, undefined, "a", "b"),
  amend: fc.option(fc.array(anyTrackedEdit, { minLength: 1, maxLength: 3 }), { nil: undefined, freq: 3 }),
  noise: fc.array(anyUntrackedEdit, { maxLength: 2 }),
});

describe("one stack for the document", () => {
  it("goes back to the state before every step and forth again, with joined and amended steps and untracked shapes in between", async () => {
    await fc.assert(
      fc.property(fc.array(anyStep, { minLength: 1, maxLength: 15 }), fc.array(fc.array(anyUntrackedEdit, { maxLength: 2 }), { minLength: 1, maxLength: 5 }), (steps, noise) => {
        const doc = createDoc();
        /** The state after each step. */
        const states = [trackedState(doc)];
        let lastKey: string | undefined;
        for (const { edits, key, amend, noise: between } of steps) {
          const tx = doc.transact("Step", () => runEdits(doc, "tracked", edits), { coalesceKey: key });
          if (tx?.patches.length) {
            if (states.length > 1 && key && key === lastKey) states.pop();
            states.push(trackedState(doc));
            lastKey = key;
            if (amend) {
              expect(doc.amendTransaction(tx.id, () => runEdits(doc, "tracked", amend))).toBe(true);
              states[states.length - 1] = trackedState(doc);
            }
          }
          runEdits(doc, "untracked", between);
        }
        let turn = 0;
        const disturb = (): void => runEdits(doc, "untracked", noise[turn++ % noise.length]!);
        for (let round = 0; round < 2; round++) {
          for (let i = states.length - 1; i > 0; i--) {
            disturb();
            expect(doc.canUndo()).toBe(true);
            expect(doc.undo()).toBe(true);
            expect(trackedState(doc)).toEqual(states[i - 1]);
          }
          expect([doc.canUndo(), doc.undo()]).toEqual([false, false]);
          for (let i = 1; i < states.length; i++) {
            disturb();
            expect(doc.canRedo()).toBe(true);
            expect(doc.redo()).toBe(true);
            expect(trackedState(doc)).toEqual(states[i]);
          }
          expect([doc.canRedo(), doc.redo()]).toEqual([false, false]);
        }
      }),
      { numRuns: 300 }
    );
  });

  it("says what comes next, and is the same object until that changes", () => {
    const doc = createDoc();
    const empty = doc.historyState();
    expect(empty).toEqual({ canUndo: false, canRedo: false, undoLabel: null, redoLabel: null, undoPageIds: [], redoPageIds: [] });
    const onHistory = vi.fn();
    doc.on("historyChange", onHistory);
    add(doc, "a");
    const one = doc.historyState();
    expect(one).toEqual({ canUndo: true, canRedo: false, undoLabel: "Add a", redoLabel: null, undoPageIds: ["p1"], redoPageIds: [] });
    // the stack is one for all pages
    expect(doc.historyState("p2")).toBe(one);
    doc.setActivePage("p2");
    doc.select(["a"]);
    doc.transact("Suggest", (tx) => tx.add("p1", box("s", { behavior: "staged" })));
    expect(doc.historyState()).toBe(one);
    expect(doc.getSnapshot().history).toBe(one);
    expect(onHistory).toHaveBeenCalledTimes(1);
    doc.undo();
    expect(doc.historyState()).toEqual({ canUndo: false, canRedo: true, undoLabel: null, redoLabel: "Add a", undoPageIds: [], redoPageIds: ["p1"] });
  });

  it("brings the selection back", () => {
    const doc = createBoxes({ pages: [{ id: "p1", shapes: [box("a"), box("b")] }], history: createHistory() });
    doc.select(["b", "a"]);
    doc.deleteSelection();
    doc.undo();
    expect(doc.getSelection().ids).toEqual(["b", "a"]);
    doc.redo();
    expect(doc.getSelection().ids).toEqual([]);
  });

  it("a new step takes away what could be redone; an untracked change does not", () => {
    const doc = createDoc();
    add(doc, "a");
    add(doc, "b");
    doc.undo();
    doc.transact("Suggest", (tx) => tx.add("p1", box("s", { behavior: "staged" })));
    expect(doc.canRedo()).toBe(true);
    add(doc, "c");
    expect([doc.canRedo(), doc.redo()]).toEqual([false, false]);
    expect(undoAll(doc)).toBe(2);
    expect(idsOn(doc, "p1")).toEqual(["s"]);
  });

  it("keeps the last steps only", () => {
    const doc = createDoc({ maxEntries: 3 });
    for (const id of "abcde") add(doc, id);
    expect(undoAll(doc)).toBe(3);
    expect(idsOn(doc, "p1")).toEqual(["a", "b"]);
    const standard = createDoc();
    for (let i = 0; i < 105; i++) add(standard, `n${i}`);
    expect(undoAll(standard)).toBe(100);
    const none = createDoc({ maxEntries: 0 });
    add(none, "a");
    expect(none.canUndo()).toBe(false);
  });

  it("keeps its state per document", () => {
    const history = createHistory();
    const [one, two] = [createBoxes({ history }), createBoxes({ history })];
    add(one, "a", "main");
    expect([one.canUndo(), two.canUndo()]).toEqual([true, false]);
    expect(two.undo()).toBe(false);
    expect(one.undo()).toBe(true);
  });

  it("does not record its own undo, nor one that a host plays, but patches of another origin", () => {
    const doc = createDoc();
    const changes = recordChanges(doc);
    add(doc, "a");
    doc.undo();
    doc.redo();
    expect(undoAll(doc)).toBe(1);
    const { patches } = changes[0]!;
    doc.applyPatches(patches, "redo", { origin: "host-undo" });
    expect(idsOn(doc, "p1")).toEqual(["a"]);
    expect(doc.canUndo()).toBe(false);
    doc.applyPatches(patches, "undo", { origin: "peer" });
    expect(idsOn(doc, "p1")).toEqual([]);
    expect(doc.undo()).toBe(true);
    expect(idsOn(doc, "p1")).toEqual(["a"]);
  });

  it("passes over a sync and what says so itself, and keeps what could be undone and redone", () => {
    const doc = createDoc();
    add(doc, "a");
    add(doc, "b");
    doc.undo();
    const before = doc.historyState();
    doc.transact("Load", (tx) => tx.add("p1", box("loaded")), { origin: "sync" });
    doc.transact("Tidy", (tx) => tx.add("p1", box("tidy")), { recordHistory: false });
    doc.transact("Draw", (tx) => tx.add("p1", box("drawn")), { origin: "user", recordHistory: false });
    expect(doc.historyState()).toBe(before);
    expect(doc.redo()).toBe(true);
    expect(undoAll(doc)).toBe(2);
    expect(idsOn(doc, "p1")).toEqual(["loaded", "tidy", "drawn"]);
  });

  it("records a sync that asks for it", () => {
    const doc = createDoc();
    doc.transact("Load", (tx) => tx.add("p1", box("loaded")), { origin: "sync", recordHistory: true });
    expect(doc.historyState().undoLabel).toBe("Load");
    expect(doc.undo()).toBe(true);
    expect(idsOn(doc, "p1")).toEqual([]);
  });

  it("can be cleared", () => {
    const doc = createDoc();
    add(doc, "a");
    add(doc, "b");
    doc.undo();
    doc.clearHistory("p2");
    expect([doc.canUndo(), doc.canRedo()]).toEqual([false, false]);
    add(doc, "c", "p1", "key");
    doc.clearHistory();
    // (nothing is joined to a step that is gone)
    add(doc, "d", "p1", "key");
    expect(undoAll(doc)).toBe(1);
    expect(idsOn(doc, "p1")).toEqual(["a", "c"]);
  });

  it("goes on after a page is removed, and passes over what was on that page alone", () => {
    const doc = createDoc();
    add(doc, "a", "p1");
    add(doc, "b", "p2");
    doc.transact("Both", (tx) => {
      tx.update("a", { x: 5 });
      tx.update("b", { x: 5 });
    });
    add(doc, "c", "p2");
    doc.removePage("p2");
    expect(doc.historyState()).toMatchObject({ canUndo: true, undoLabel: "Both" });
    expect(doc.undo()).toBe(true);
    expect(doc.getShape("a")!.x).toBe(0);
    expect(doc.historyState()).toMatchObject({ undoLabel: "Add a", redoLabel: "Both" });
    expect(doc.undo()).toBe(true);
    expect(doc.undo()).toBe(false);
    expect(doc.pageIds).toEqual(["p1"]);
    expect([doc.redo(), doc.redo(), doc.redo()]).toEqual([true, true, false]);
    expect(doc.getShape("a")!.x).toBe(5);
  });
});

describe("joined steps", () => {
  const at = (ms: number): void => void vi.setSystemTime(1_000_000 + ms);

  it("those with one key that follow each other closely", () => {
    const doc = createDoc();
    add(doc, "a", "p1", "key");
    // (each time counts from the last one)
    at(800);
    add(doc, "b", "p1", "key");
    at(1600);
    add(doc, "c", "p2", "key");
    expect(doc.historyState()).toMatchObject({ undoLabel: "Add a", undoPageIds: ["p1", "p2"] });
    at(2401);
    add(doc, "d", "p1", "key");
    at(2402);
    add(doc, "e", "p1", "other");
    add(doc, "f", "p1");
    add(doc, "g", "p1");
    expect(undoAll(doc)).toBe(5);
    expect(doc.redo()).toBe(true);
    expect([...idsOn(doc, "p1"), ...idsOn(doc, "p2")]).toEqual(["a", "b", "c"]);
  });

  it("the time can be set", () => {
    const doc = createDoc({ coalesceMs: 50 });
    add(doc, "a", "p1", "key");
    at(50);
    add(doc, "b", "p1", "key");
    at(101);
    add(doc, "c", "p1", "key");
    expect(undoAll(doc)).toBe(2);
  });

  it("not over an undo, a redo or another step; an untracked change does not count", () => {
    const doc = createDoc();
    add(doc, "a", "p1", "key");
    add(doc, "b", "p1");
    doc.undo();
    add(doc, "c", "p1", "key");
    doc.undo();
    doc.redo();
    add(doc, "d", "p1", "key");
    doc.transact("Suggest", (tx) => tx.add("p1", box("s", { behavior: "staged" })), { coalesceKey: "key" });
    add(doc, "e", "p1", "key");
    const steps = [];
    while (doc.canUndo()) {
      steps.push(doc.historyState().undoLabel);
      doc.undo();
    }
    expect(steps).toEqual(["Add d", "Add c", "Add a"]);
  });

  it("a nudge that is repeated", () => {
    const doc = createBoxes({ pages: [{ id: "main", shapes: [box("a")] }], history: createHistory() });
    doc.select(["a"]);
    for (let i = 0; i < 5; i++) doc.nudgeSelection(1, 2);
    expect(doc.getShape("a")).toMatchObject({ x: 5, y: 10 });
    expect(undoAll(doc)).toBe(1);
    expect(doc.getShape("a")).toMatchObject({ x: 0, y: 0 });
  });

  it("have all their patches one after the other, those of one shape too", () => {
    const applyPatches = vi.fn();
    const doc = { pageIds: ["p1"], applyPatches } as unknown as DoodlDocument;
    const history = createHistory().attach(doc).history!;
    const patch = (id: string, from: number | null, to: number | null, beforePrevId?: string | null, afterPrevId?: string | null): ShapePatch => {
      const shape = (x: number | null): BaseShape | null => (x === null ? null : box(id, { x }));
      return { pageId: "p1", id, before: shape(from), after: shape(to), beforePrevId, afterPrevId };
    };
    const lists = [[patch("a", 0, 1, "b", "c")], [patch("a", 1, 2, "c", null), patch("b", 0, null, "a")], [patch("a", 2, 2, null, "c")]];
    const record = (id: number, patches: readonly ShapePatch[], recordHistory = true): void => {
      const step: DocumentTransaction = { id, label: "Drag", origin: "user", recordHistory, pageIds: ["p1"], patches, selectionBefore: [`${id}`], selectionAfter: [`${id + 1}`], time: id, coalesceKey: "drag" };
      history.record(step);
    };
    record(1, lists[0]!);
    record(2, lists[1]!);
    record(3, []);
    record(4, lists[1]!, false);
    // the step is found by each transaction that is in it
    expect(history.amend(1, () => lists[2]!)).toBe(true);
    expect(history.amend(2, () => [])).toBe(true);
    const commit = vi.fn(() => []);
    expect(history.amend(3, commit)).toBe(false);
    expect(commit).not.toHaveBeenCalled();
    expect(history.undo()).toBe(true);
    expect(applyPatches).toHaveBeenLastCalledWith(lists.flat(), "undo", { selection: ["1"] });
    expect(history.redo()).toBe(true);
    expect(applyPatches).toHaveBeenLastCalledWith(lists.flat(), "redo", { selection: ["3"] });
  });
});

describe("a step that is added to", () => {
  it("goes back with one undo, also when it is not the last", () => {
    const doc = createDoc();
    const first = add(doc, "a")!;
    add(doc, "b");
    expect(doc.amendTransaction(first.id, (tx) => tx.update("a", { text: "read later" }))).toBe(true);
    expect(doc.historyState().undoLabel).toBe("Add b");
    doc.undo();
    expect(doc.getShape("a")!.text).toBe("read later");
    doc.undo();
    expect(idsOn(doc, "p1")).toEqual([]);
    doc.redo();
    expect(doc.getShape("a")!.text).toBe("read later");
    doc.redo();
    expect(idsOn(doc, "p1")).toEqual(["a", "b"]);
  });

  it("has to be there: not undone, not dropped", () => {
    const doc = createDoc({ maxEntries: 1 });
    const change = vi.fn();
    const a = add(doc, "a")!;
    const b = add(doc, "b")!;
    expect(doc.amendTransaction(a.id, change)).toBe(false);
    doc.undo();
    expect(doc.amendTransaction(b.id, change)).toBe(false);
    expect(change).not.toHaveBeenCalled();
    doc.redo();
    expect(doc.amendTransaction(b.id, (tx) => tx.add("p2", box("c")))).toBe(true);
    expect(doc.historyState().undoPageIds).toEqual(["p1", "p2"]);
    doc.undo();
    expect([idsOn(doc, "p1"), idsOn(doc, "p2")]).toEqual([["a"], []]);
  });
});

describe("a stack for each page", () => {
  const perPage = (options: HistoryOptions = {}) => createDoc({ mode: "per-page", ...options });

  const anyOwnEdit = fc.record({ pageId: fc.constantFrom(...PAGES), kind: fc.constantFrom("add", "add", "move", "remove", "front", "back"), pick: fc.nat() });
  let made = 0;
  const edit = (doc: BoxDocument, { pageId, kind, pick }: { pageId: string; kind: string; pick: number }): void => {
    const ids = idsOn(doc, pageId);
    const id = ids[pick % Math.max(ids.length, 1)];
    if (kind === "add" || !id) doc.transact("Add", (tx) => tx.add(pageId, box(`n${++made}`)));
    else if (kind === "move") doc.transact("Move", (tx) => tx.update(id, { x: ++made }));
    else if (kind === "remove") doc.transact("Remove", (tx) => tx.remove(id));
    else if (kind === "front") doc.bringToFront([id]);
    else doc.sendToBack([id]);
  };

  it("goes back and forth on one page and leaves the other as it is, in whatever order pages take turns", async () => {
    await fc.assert(
      fc.property(fc.array(anyOwnEdit, { minLength: 1, maxLength: 30 }), fc.array(fc.record({ pageId: fc.constantFrom(...PAGES), isUndo: fc.boolean() }), { maxLength: 60 }), (edits, turns) => {
        const doc = perPage();
        const states: Record<string, (readonly BaseShape[])[]> = { p1: [[]], p2: [[]] };
        const changes = recordChanges(doc);
        for (const one of edits) {
          const count = changes.length;
          edit(doc, one);
          if (changes.length > count) states[one.pageId]!.push(doc.getPageSnapshot(one.pageId));
        }
        const place: Record<string, number> = { p1: states.p1!.length - 1, p2: states.p2!.length - 1 };
        for (const { pageId, isUndo } of turns) {
          const other = pageId === "p1" ? "p2" : "p1";
          const otherShapes = doc.getPageSnapshot(other);
          const otherState = doc.historyState(other);
          const next = place[pageId]! + (isUndo ? -1 : 1);
          const isPossible = next >= 0 && next < states[pageId]!.length;
          expect(isUndo ? doc.canUndo(pageId) : doc.canRedo(pageId)).toBe(isPossible);
          expect(isUndo ? doc.undo(pageId) : doc.redo(pageId)).toBe(isPossible);
          if (isPossible) place[pageId] = next;
          expect(doc.getPageSnapshot(pageId)).toEqual(states[pageId]![place[pageId]!]);
          expect(doc.getPageSnapshot(other)).toBe(otherShapes);
          expect(doc.historyState(other)).toBe(otherState);
        }
      }),
      { numRuns: 200 }
    );
  });

  it("without a page means the active one", () => {
    const doc = perPage();
    add(doc, "a", "p1");
    add(doc, "b", "p2");
    expect(doc.getSnapshot().history.undoLabel).toBe("Add a");
    doc.setActivePage("p2");
    expect(doc.getSnapshot().history.undoLabel).toBe("Add b");
    doc.undo();
    expect([idsOn(doc, "p1"), idsOn(doc, "p2")]).toEqual([["a"], []]);
  });

  it("a step of two pages is in the undo of both, and goes back as a whole", () => {
    const doc = perPage();
    add(doc, "a", "p1");
    add(doc, "b", "p2");
    doc.transact("Move over", (tx) => {
      const shape = tx.get("a")!;
      tx.remove("a");
      tx.add("p2", shape);
    });
    expect(doc.historyState("p1")).toEqual({ ...doc.historyState("p2"), undoLabel: "Move over" });
    expect([...doc.historyState("p1").undoPageIds].sort()).toEqual(["p1", "p2"]);
    expect(doc.undo("p1")).toBe(true);
    expect([idsOn(doc, "p1"), idsOn(doc, "p2")]).toEqual([["a"], ["b"]]);
    expect([doc.historyState("p1").undoLabel, doc.historyState("p2").undoLabel]).toEqual(["Add a", "Add b"]);
    expect(doc.redo("p2")).toBe(true);
    expect([idsOn(doc, "p1"), idsOn(doc, "p2")]).toEqual([[], ["b", "a"]]);
  });

  /** Adds a shape to each of the pages, or moves the one that is there, in one step. */
  const touchPages = (doc: BoxDocument, x: number, ...pageIds: readonly string[]) =>
    doc.transact(`Step ${x}`, (tx) => {
      for (const pageId of pageIds) {
        if (tx.get(`on-${pageId}`)) tx.update(`on-${pageId}`, { x });
        else tx.add(pageId, box(`on-${pageId}`, { x }));
      }
    });
  const placesOn = (doc: BoxDocument): Record<string, number> =>
    Object.fromEntries(doc.pageIds.flatMap((id) => doc.getPageSnapshot(id).map((shape) => [id, shape.x])));

  it("a step of two pages waits in one's undo for what was done after it on the other", () => {
    const doc = perPage();
    touchPages(doc, 1, "p1", "p2");
    touchPages(doc, 50, "p1");
    expect(doc.historyState("p2")).toMatchObject({ canUndo: false, undoLabel: null, undoPageIds: [] });
    expect([doc.canUndo("p2"), doc.undo("p2")]).toEqual([false, false]);
    expect(placesOn(doc)).toEqual({ p1: 50, p2: 1 });
    expect([doc.undo("p1"), doc.canUndo("p2"), doc.undo("p2")]).toEqual([true, true, true]);
    expect(placesOn(doc)).toEqual({});
    expect([doc.redo("p2"), doc.redo("p1")]).toEqual([true, true]);
    expect(placesOn(doc)).toEqual({ p1: 50, p2: 1 });
  });

  it("and in one's redo for what it was made on", () => {
    const doc = perPage();
    touchPages(doc, 1, "p1");
    touchPages(doc, 2, "p1", "p2");
    expect([doc.undo("p2"), doc.undo("p1")]).toEqual([true, true]);
    expect(doc.historyState("p2")).toMatchObject({ canRedo: false, redoLabel: null, redoPageIds: [] });
    expect([doc.canRedo("p2"), doc.redo("p2")]).toEqual([false, false]);
    expect(placesOn(doc)).toEqual({});
    expect([doc.redo("p1"), doc.canRedo("p2"), doc.redo("p2")]).toEqual([true, true, true]);
    expect(placesOn(doc)).toEqual({ p1: 2, p2: 2 });
  });

  it("steps that share no page do not wait, and those that hang together do, along the whole chain", () => {
    const apart = perPage();
    touchPages(apart, 1, "p1");
    touchPages(apart, 2, "p2");
    expect(apart.undo("p1")).toBe(true);
    expect(placesOn(apart)).toEqual({ p2: 2 });

    const chain = createBoxes({ pages: ["p1", "p2", "p3"].map((id) => ({ id })), history: createHistory({ mode: "per-page" }) });
    touchPages(chain, 1, "p1", "p2");
    touchPages(chain, 2, "p2", "p3");
    touchPages(chain, 3, "p3");
    expect([chain.undo("p1"), chain.undo("p2")]).toEqual([false, false]);
    expect(placesOn(chain)).toEqual({ p1: 1, p2: 2, p3: 3 });
    expect([chain.undo("p3"), chain.undo("p1"), chain.undo("p2"), chain.undo("p1")]).toEqual([true, false, true, true]);
    expect(placesOn(chain)).toEqual({});
  });

  it("nothing waits for a page that is gone", () => {
    const doc = perPage();
    touchPages(doc, 1, "p1", "p2");
    touchPages(doc, 2, "p2");
    expect(doc.canUndo("p1")).toBe(false);
    doc.removePage("p2");
    expect(doc.undo("p1")).toBe(true);
    expect(placesOn(doc)).toEqual({});
  });

  it("in whatever order pages are undone, what is left is what the steps that are left make", async () => {
    const ids = ["p1", "p2", "p3"];
    const anyPages = fc.subarray(ids, { minLength: 1 });
    await fc.assert(
      fc.property(fc.array(anyPages, { minLength: 1, maxLength: 8 }), fc.array(fc.record({ pageId: fc.constantFrom(...ids), isUndo: fc.boolean() }), { maxLength: 30 }), (steps, turns) => {
        const doc = createBoxes({ pages: ids.map((id) => ({ id })), history: createHistory({ mode: "per-page" }) });
        steps.forEach((pageIds, i) => touchPages(doc, i + 1, ...pageIds));
        const isDone = steps.map(() => true);
        for (const { pageId, isUndo } of turns) {
          const can = isUndo ? doc.canUndo(pageId) : doc.canRedo(pageId);
          const label = isUndo ? doc.historyState(pageId).undoLabel : doc.historyState(pageId).redoLabel;
          expect(isUndo ? doc.undo(pageId) : doc.redo(pageId)).toBe(can);
          if (can) isDone[Number(label!.slice(5)) - 1] = !isUndo;
          const expected = Object.fromEntries(ids.flatMap((id) => {
            const last = steps.reduce((found, pageIds, i) => (isDone[i] && pageIds.includes(id) ? i : found), -1);
            return last < 0 ? [] : [[id, last + 1]];
          }));
          expect(placesOn(doc)).toEqual(expected);
          // no step is done without the ones before it on its pages
          steps.forEach((pageIds, i) => {
            if (isDone[i]) steps.slice(0, i).forEach((earlier, k) => expect(isDone[k] || !earlier.some((id) => pageIds.includes(id))).toBe(true));
          });
        }
        // and all of it can be undone
        while (ids.some((id) => doc.undo(id)));
        expect(placesOn(doc)).toEqual({});
      }),
      { numRuns: 300 }
    );
  });

  it("a new step takes away the redo of its own page, and what could only follow that", () => {
    const doc = perPage();
    add(doc, "a", "p1");
    add(doc, "b", "p2");
    doc.undo("p1");
    doc.undo("p2");
    add(doc, "c", "p2");
    expect([doc.canRedo("p1"), doc.canRedo("p2")]).toEqual([true, false]);

    const linked = perPage();
    linked.transact("Both", (tx) => {
      tx.add("p1", box("a"));
      tx.add("p2", box("b"));
    });
    linked.transact("Move a", (tx) => tx.update("a", { x: 5 }));
    linked.undo("p1");
    linked.undo("p1");
    add(linked, "c", "p2");
    // "Move a" is on page 1 alone, but without "Both" there is no shape it could move
    expect([linked.canRedo("p1"), linked.canRedo("p2")]).toEqual([false, false]);
  });

  it("keeps the last steps of each page", () => {
    const doc = perPage({ maxEntries: 2 });
    for (const id of "abc") add(doc, id, "p1");
    add(doc, "z", "p2");
    expect([undoAll(doc, "p1"), undoAll(doc, "p2")]).toEqual([2, 1]);
    expect(idsOn(doc, "p1")).toEqual(["a"]);
  });

  it("is cleared for one page", () => {
    const doc = perPage();
    add(doc, "a", "p1");
    add(doc, "b", "p2");
    doc.clearHistory("p1");
    expect([doc.canUndo("p1"), doc.canUndo("p2")]).toEqual([false, true]);
    doc.clearHistory();
    expect(doc.canUndo("p2")).toBe(false);
  });

  it("does not join a step over one of another page", () => {
    const doc = perPage();
    add(doc, "a", "p1", "key");
    add(doc, "b", "p2");
    add(doc, "c", "p1", "key");
    expect([undoAll(doc, "p1"), undoAll(doc, "p2")]).toEqual([2, 1]);
  });
});
