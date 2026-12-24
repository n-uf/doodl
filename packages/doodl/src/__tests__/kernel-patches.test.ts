/**
 * Property tests 1 and 2 of the v2 architecture council: patches take every change back and make it
 * again, whatever untracked shapes do in between, and a host can keep its own undo with them.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { DocumentTransaction } from "../contracts";
import { extendBehavior } from "../kernel/behavior";
import {
  anyTrackedEdit,
  anyUntrackedEdit,
  type BoxDocument,
  type BoxShape,
  box,
  createBoxes,
  createTestHistory,
  type Edit,
  idsOn,
  PAGES,
  recordChanges,
  runEdits,
  trackedState,
} from "../kernel/__tests__/harness";

const pages = PAGES.map((id) => ({ id }));

type Step = { readonly family: "tracked" | "untracked"; readonly edits: readonly Edit[] };
const anySteps: fc.Arbitrary<Step[]> = fc.array(
  fc.oneof(
    { weight: 3, arbitrary: fc.record({ family: fc.constant("tracked" as const), edits: fc.array(anyTrackedEdit, { minLength: 1, maxLength: 5 }) }) },
    { weight: 2, arbitrary: fc.record({ family: fc.constant("untracked" as const), edits: fc.array(anyUntrackedEdit, { minLength: 1, maxLength: 3 }) }) }
  ),
  { minLength: 1, maxLength: 25 }
);
/** What untracked shapes do between two steps of undo. */
const anyNoise = fc.array(fc.array(anyUntrackedEdit, { maxLength: 2 }), { minLength: 1, maxLength: 8 });

/** Makes the steps, and gives the transactions with a tracked change and the tracked state around each. */
function play(doc: BoxDocument, steps: readonly Step[]) {
  const all = recordChanges(doc);
  const states = [trackedState(doc)];
  const transactions: DocumentTransaction<BoxShape>[] = [];
  for (const { family, edits } of steps) {
    // (three edits or more are one transaction, fewer are one each)
    for (const batch of edits.length > 2 ? [edits] : edits.map((edit) => [edit])) {
      const from = all.length;
      runEdits(doc, family, batch);
      for (const tx of all.slice(from).filter(({ patches }) => patches.length)) {
        transactions.push(tx);
        states.push(trackedState(doc));
      }
    }
  }
  return { all, transactions, states };
}

describe("property 1: patches take a change back and make it again", () => {
  it("restores the tracked shapes and their order, with untracked shapes coming and going", async () => {
    await fc.assert(
      fc.property(anySteps, anyNoise, (steps, noise) => {
        const doc = createBoxes({ pages });
        const { transactions, states } = play(doc, steps);
        let turn = 0;
        const disturb = (): void => runEdits(doc, "untracked", noise[turn++ % noise.length]!);
        for (let round = 0; round < 2; round++) {
          for (let i = transactions.length - 1; i >= 0; i--) {
            disturb();
            doc.applyPatches(transactions[i]!.patches, "undo");
            expect(trackedState(doc)).toEqual(states[i]);
          }
          for (let i = 0; i < transactions.length; i++) {
            disturb();
            doc.applyPatches(transactions[i]!.patches, "redo");
            expect(trackedState(doc)).toEqual(states[i + 1]);
          }
        }
      }),
      { numRuns: 400 }
    );
  });

  it("restores the selection it is given", async () => {
    await fc.assert(
      fc.property(anySteps, fc.array(fc.nat(), { maxLength: 6 }), (steps, picks) => {
        const doc = createBoxes({ pages });
        const { transactions } = play(doc, steps);
        const ids = PAGES.flatMap((pageId) => idsOn(doc, pageId));
        doc.select(picks.flatMap((pick) => ids[pick % Math.max(ids.length, 1)] ?? []));
        const before = doc.getSelection();
        const all = recordChanges(doc);
        doc.deleteSelection();
        const tx = all.at(-1);
        if (!tx || !transactions.length) return;
        expect(tx.selectionBefore).toEqual(before.ids);
        doc.applyPatches(tx.patches, "undo", { selection: tx.selectionBefore });
        // (what is not tracked does not come back, so it is not selected either)
        expect(doc.getSelection().ids).toEqual(before.ids.filter((id) => doc.getShape(id)));
        doc.applyPatches(tx.patches, "redo", { selection: tx.selectionAfter });
        expect(doc.getSelection().ids).toEqual(tx.selectionAfter);
      })
    );
  });

  it("plays the patches of many transactions in one call", async () => {
    await fc.assert(
      fc.property(anySteps, (steps) => {
        const doc = createBoxes({ pages });
        const { transactions, states } = play(doc, steps);
        const patches = transactions.flatMap((tx) => tx.patches);
        doc.applyPatches(patches, "undo");
        expect(trackedState(doc)).toEqual({});
        doc.applyPatches(patches, "redo");
        expect(trackedState(doc)).toEqual(states.at(-1));
      }),
      { numRuns: 200 }
    );
  });

  it("the transaction of an undo can be undone itself", async () => {
    await fc.assert(
      fc.property(anySteps, (steps) => {
        const doc = createBoxes({ pages });
        const { all, transactions, states } = play(doc, steps);
        for (const tx of [...transactions].reverse()) doc.applyPatches(tx.patches, "undo");
        const undos = all.filter((tx) => tx.origin === "undo");
        for (const tx of undos.reverse()) doc.applyPatches(tx.patches, "undo", { origin: "again" });
        expect(trackedState(doc)).toEqual(states.at(-1));
      }),
      { numRuns: 200 }
    );
  });

  it("names each shape once, and only tracked ones", async () => {
    await fc.assert(
      fc.property(anySteps, (steps) => {
        for (const { patches, pageIds } of play(createBoxes({ pages }), steps).all) {
          expect(patches.every(({ id }) => id.startsWith("tracked"))).toBe(true);
          expect(new Set(patches.map(({ id, pageId }) => `${pageId}/${id}`)).size).toBe(patches.length);
          expect(patches.every(({ pageId }) => pageIds.includes(pageId))).toBe(true);
        }
      })
    );
  });
});

describe("property 2: a host keeps its own undo", () => {
  it("undo, redo and amend do nothing, and every tracked change has all it takes to replay it", async () => {
    await fc.assert(
      fc.property(anySteps, fc.boolean(), (steps, isOmitted) => {
        const doc = createBoxes(isOmitted ? { pages } : { pages, history: false });
        // the host's copy gets the patches as JSON, as over a wire
        const mirror = createBoxes({ pages });
        const { all, transactions, states } = play(doc, steps);
        const wire = transactions.map((tx) => JSON.parse(JSON.stringify(tx.patches)) as typeof tx.patches);

        expect(doc.hasHistory).toBe(false);
        const before = doc.getSnapshot();
        const count = all.length;
        let ran = 0;
        expect([doc.canUndo(), doc.canRedo(), doc.undo(), doc.redo(), doc.undo("p1")]).toEqual([false, false, false, false, false]);
        expect(doc.amendTransaction(all.at(-1)?.id ?? 1, () => ran++)).toBe(false);
        expect(ran).toBe(0);
        expect(doc.getSnapshot()).toBe(before);
        expect(all).toHaveLength(count);
        expect(before.history).toEqual({ canUndo: false, canRedo: false, undoLabel: null, redoLabel: null, undoPageIds: [], redoPageIds: [] });
        for (let i = 1; i < all.length; i++) expect(all[i]!.id).toBeGreaterThan(all[i - 1]!.id);

        wire.forEach((patches, i) => {
          mirror.applyPatches(patches, "redo", { origin: "remote" });
          expect(trackedState(mirror)).toEqual(JSON.parse(JSON.stringify(states[i + 1])));
        });
        for (let i = wire.length - 1; i >= 0; i--) {
          mirror.applyPatches(wire[i]!, "undo", { origin: "host-undo" });
          expect(trackedState(mirror)).toEqual(JSON.parse(JSON.stringify(states[i])));
        }
      }),
      { numRuns: 200 }
    );
  });
});

describe("the built-in undo", () => {
  it("goes back to every state and forth again, selection too", async () => {
    await fc.assert(
      fc.property(anySteps, (steps) => {
        const history = createTestHistory();
        const doc = createBoxes({ pages, history });
        const { transactions, states } = play(doc, steps);
        expect(history.recorded.map((tx) => tx.id)).toEqual(transactions.map((tx) => tx.id));
        for (let i = transactions.length - 1; i >= 0; i--) {
          expect(doc.undo()).toBe(true);
          expect(trackedState(doc)).toEqual(states[i]);
        }
        expect(doc.undo()).toBe(false);
        for (let i = 0; i < transactions.length; i++) {
          expect(doc.redo()).toBe(true);
          expect(trackedState(doc)).toEqual(states[i + 1]);
        }
        expect(doc.redo()).toBe(false);
        // (undo and redo are not steps themselves)
        expect(history.recorded).toHaveLength(transactions.length);
      })
    );
  });
});

describe("a patch", () => {
  const setup = () => {
    const doc = createBoxes({ pages: [{ id: "main", shapes: [box("a"), box("b"), box("c")] }] });
    return { doc, changes: recordChanges(doc) };
  };

  it("of an added, a changed and a removed shape names the tracked neighbour below", () => {
    const { doc, changes } = setup();
    const b = doc.getShape("b");
    doc.transact("Add", (tx) => tx.add("main", box("d")));
    doc.transact("Change", (tx) => tx.update("b", { x: 5 }));
    doc.transact("Remove", (tx) => tx.remove("a"));
    expect(changes.map((tx) => tx.patches)).toEqual([
      [{ pageId: "main", id: "d", before: null, after: box("d"), afterPrevId: "c" }],
      [{ pageId: "main", id: "b", before: b, after: { ...b, x: 5 }, beforePrevId: "a", afterPrevId: "a" }],
      [{ pageId: "main", id: "a", before: box("a"), after: null, beforePrevId: null }],
    ]);
  });

  it("of a moved shape has the same object on both sides", () => {
    const { doc, changes } = setup();
    doc.bringToFront(["a"]);
    const [patch] = changes[0]!.patches;
    expect(patch).toEqual({ pageId: "main", id: "a", before: box("a"), after: box("a"), beforePrevId: null, afterPrevId: "c" });
    expect(patch!.before).toBe(patch!.after);
  });

  it("does not name untracked neighbours", () => {
    const { doc, changes } = setup();
    doc.transact("Add", (tx) => tx.add("main", box("u", { behavior: extendBehavior("staged", { zOrder: 100 }) })));
    expect(changes[0]!.patches).toEqual([]);
    expect(changes[0]!.pageIds).toEqual(["main"]);
    doc.transact("Add", (tx) => tx.add("main", box("d")));
    expect(idsOn(doc)).toEqual(["a", "b", "c", "u", "d"]);
    expect(changes[1]!.patches[0]!.afterPrevId).toBe("c");
  });

  it("forwards what a piece was split from, also when it is made again", () => {
    const { doc, changes } = setup();
    doc.transact("Erase", (tx) => tx.add("main", box("a2"), { splitFromId: "a" }));
    expect(changes[0]!.patches[0]!.splitFromId).toBe("a");
    doc.applyPatches(changes[0]!.patches, "undo");
    doc.applyPatches(changes[0]!.patches, "redo");
    expect(changes[2]!.patches[0]!.splitFromId).toBe("a");
  });

  it("keeps the suggestion that was accepted, for undo", () => {
    const { doc, changes } = setup();
    doc.transact("Suggest", (tx) => tx.add("main", box("s", { behavior: "staged" })));
    doc.transact("Accept", (tx) => tx.update("s", { behavior: "interactive" }));
    expect(idsOn(doc)).toEqual(["a", "b", "c", "s"]);
    doc.applyPatches(changes[1]!.patches, "undo");
    expect(doc.getShape("s")!.behavior).toBe("staged");
    expect(idsOn(doc)).toEqual(["s", "a", "b", "c"]);
  });

  it("puts a suggestion that is accepted again where it was, wherever it went meanwhile", () => {
    const { doc, changes } = setup();
    const between = extendBehavior("staged", { zOrder: 100 });
    doc.transact("Suggest", (tx) => {
      tx.add("main", box("s", { behavior: between }));
      tx.reorder(["s"], "a");
    });
    doc.transact("Accept", (tx) => tx.update("s", { behavior: "interactive" }));
    expect(changes[1]!.patches[0]).toMatchObject({ beforePrevId: "a", afterPrevId: "a" });
    doc.applyPatches(changes[1]!.patches, "undo");
    doc.bringToFront(["s"]);
    doc.applyPatches(changes[1]!.patches, "redo");
    expect(idsOn(doc)).toEqual(["a", "s", "b", "c"]);
  });

  it("does not bring back a shape that is gone, nor add one that is there", () => {
    const { doc, changes } = setup();
    doc.transact("Change", (tx) => tx.update("b", { x: 5 }));
    doc.transact("Remove", (tx) => tx.remove("b"));
    const [change, removal] = changes as [DocumentTransaction<BoxShape>, DocumentTransaction<BoxShape>];
    doc.applyPatches(change.patches, "undo");
    expect(doc.getShape("b")).toBeUndefined();
    doc.applyPatches(removal.patches, "undo");
    doc.transact("Change", (tx) => tx.update("b", { y: 9 }));
    doc.applyPatches(removal.patches, "undo");
    expect(doc.getShape("b")).toMatchObject({ x: 5, y: 9 });
    doc.removePage("main");
    doc.applyPatches(removal.patches, "undo");
    expect(doc.pageIds).toEqual([]);
  });

  it("changes back only what it changed: a shape stays where the page took it meanwhile", () => {
    const { doc, changes } = setup();
    doc.transact("Colour", (tx) => tx.update("b", { style: { fill: "red" }, text: "new" }));
    doc.reprojectPage("main", (shape) => ({ ...shape, y: shape.y - 40 }));
    doc.applyPatches(changes[0]!.patches, "undo");
    expect(doc.getShape("b")).toEqual(box("b", { y: -40 }));
    expect("text" in doc.getShape("b")!).toBe(false);
    doc.applyPatches(changes[0]!.patches, "redo");
    expect(doc.getShape("b")).toEqual(box("b", { y: -40, style: { fill: "red" }, text: "new" }));
  });

  it("is quick for a page of many shapes", () => {
    const { doc, changes } = setup();
    const many = Array.from({ length: 5000 }, (_, i) => box(`n${i}`));
    const start = performance.now();
    doc.transact("Add", (tx) => many.forEach((shape) => tx.add("main", shape)));
    doc.transact("Change", (tx) => many.forEach(({ id }) => tx.update(id, { x: 1 })));
    doc.transact("Remove", (tx) => many.forEach(({ id }) => tx.remove(id)));
    for (const { patches } of changes.slice(0, 3).reverse()) doc.applyPatches(patches, "undo");
    expect(idsOn(doc)).toEqual(["a", "b", "c"]);
    // (about 0.2 s here; a search of the page for each shape at each step takes many times that)
    expect(performance.now() - start).toBeLessThan(5000);
  });
});
