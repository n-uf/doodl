/** Property test 5 of the v2 architecture council: previews and a moving page do not touch what is committed. */
import * as fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import type { EphemeralEntry } from "../contracts";
import { box, type BoxShape, createBoxes, createTestHistory, recordChanges, schema } from "../kernel/__tests__/harness";

const pages = [
  { id: "p1", shapes: [box("a"), box("b", { behavior: "staged" })] },
  { id: "p2", shapes: [box("c")] },
];
const anyActor = fc.constantFrom("local", "peer:1", "peer:2", "pending-text-selection");
const anyPageId = fc.constantFrom("p1", "p2");
const anyStep = fc.oneof(
  fc.record({ kind: fc.constant("set" as const), actorId: anyActor, pageId: anyPageId, x: fc.integer() }),
  fc.record({ kind: fc.constant("clear" as const), actorId: anyActor, pageId: fc.option(anyPageId, { nil: undefined }) }),
  fc.record({ kind: fc.constant("reproject" as const), pageId: anyPageId, dy: fc.integer({ min: -50, max: 50 }) })
);

describe("property 5: previews and reprojection leave the rest alone", () => {
  it("whatever actors set and clear, and wherever a page goes", async () => {
    await fc.assert(
      fc.property(fc.array(anyStep, { minLength: 100, maxLength: 300 }), (steps) => {
        const history = createTestHistory();
        const doc = createBoxes({ pages, history });
        doc.transact("Move", (tx) => tx.update("a", { x: 7 }));
        doc.select(["a", "c"]);
        const changes = recordChanges(doc);
        const cancel = vi.fn();
        doc.beginGesture({ pageId: "p1", cancel });
        const onSnapshot = vi.fn();
        const onEphemeral = vi.fn();
        const onReproject = vi.fn();
        doc.subscribe(onSnapshot);
        doc.subscribeEphemeral(onEphemeral);
        doc.on("reproject", onReproject);
        const selection = doc.getSelection();
        const historyState = doc.historyState();
        const model = new Map<string, EphemeralEntry<BoxShape>>();
        const moved = { p1: 0, p2: 0 };

        for (const step of steps) {
          const before = doc.getSnapshot();
          const calls = onSnapshot.mock.calls.length;
          if (step.kind === "reproject") {
            const ephemeralCalls = onEphemeral.mock.calls.length;
            doc.reprojectPage(step.pageId, (shape) => (step.dy ? { ...shape, y: shape.y + step.dy } : shape));
            moved[step.pageId as "p1"] += step.dy;
            expect(onReproject).toHaveBeenCalledTimes(step.dy ? 1 : 0);
            if (step.dy) expect(onReproject).toHaveBeenCalledWith({ pageId: step.pageId });
            onReproject.mockClear();
            expect(onEphemeral.mock.calls.length).toBe(ephemeralCalls);
            expect(onSnapshot.mock.calls.length).toBe(calls + (step.dy ? 1 : 0));
            const other = step.pageId === "p1" ? "p2" : "p1";
            expect(doc.getSnapshot().pages.get(other)).toBe(before.pages.get(other));
          } else {
            if (step.kind === "set") {
              const entry = { actorId: step.actorId, pageId: step.pageId, kind: "transform" as const, shapes: [box("a", { x: step.x })], hidesIds: ["a"] };
              doc.ephemeral.set(entry);
              model.set(`${step.actorId} ${step.pageId}`, entry);
              expect(doc.ephemeral.get(step.actorId, step.pageId)).toBe(entry);
            } else {
              doc.ephemeral.clear(step.actorId, step.pageId);
              for (const pageId of step.pageId ? [step.pageId] : ["p1", "p2"]) model.delete(`${step.actorId} ${pageId}`);
            }
            expect(doc.getSnapshot()).toBe(before);
            expect(doc.getSnapshot().version).toBe(before.version);
            expect(onSnapshot.mock.calls.length).toBe(calls);
          }
          expect(new Set(doc.getEphemeralSnapshot())).toEqual(new Set(model.values()));
        }

        expect(changes).toEqual([]);
        expect(history.recorded).toHaveLength(1);
        expect(doc.historyState()).toBe(historyState);
        expect(doc.getSelection()).toBe(selection);
        expect(doc.hasGesture).toBe(true);
        expect(cancel).not.toHaveBeenCalled();
        expect([doc.getShape("a"), doc.getShape("b"), doc.getShape("c")]).toEqual([
          box("a", { x: 7, y: moved.p1 }),
          box("b", { y: moved.p1, behavior: "staged" }),
          box("c", { y: moved.p2 }),
        ]);
      }),
      { numRuns: 50 }
    );
  });
});

describe("the ephemeral store", () => {
  const entry = (actorId: string, pageId: string): EphemeralEntry<BoxShape> => ({ actorId, pageId, kind: "cursor", cursor: { point: { x: 1, y: 2 } } });

  it("gives the same array until an entry of the page changes", () => {
    const doc = createBoxes({ pages });
    const nothing = doc.getEphemeralSnapshot("p2");
    expect(nothing).toEqual([]);
    doc.ephemeral.set(entry("peer:1", "p1"));
    const [one, all] = [doc.getEphemeralSnapshot("p1"), doc.getEphemeralSnapshot()];
    expect(doc.getEphemeralSnapshot("p1")).toBe(one);
    expect(doc.getEphemeralSnapshot("p2")).toBe(nothing);
    doc.ephemeral.set(entry("peer:1", "p2"));
    expect(doc.getEphemeralSnapshot("p1")).toBe(one);
    expect(doc.getEphemeralSnapshot("p2")).toHaveLength(1);
    expect(doc.getEphemeralSnapshot()).not.toBe(all);
    expect(doc.getEphemeralSnapshot()).toHaveLength(2);
  });

  it("tells only of what changed, and keeps no entries of a page that is gone", () => {
    const doc = createBoxes({ pages });
    const listener = vi.fn();
    const stop = doc.subscribeEphemeral(listener);
    const mine = entry("local", "p1");
    doc.ephemeral.set(mine);
    doc.ephemeral.set(mine);
    expect(listener).toHaveBeenCalledTimes(1);
    doc.ephemeral.clear("peer:9");
    doc.ephemeral.clear("local", "p2");
    expect(listener).toHaveBeenCalledTimes(1);
    doc.removePage("p1");
    expect(listener).toHaveBeenCalledTimes(2);
    expect(doc.getEphemeralSnapshot()).toEqual([]);
    stop();
    doc.ephemeral.set(entry("local", "p2"));
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("hides committed shapes from the paint while the entry is there", () => {
    const doc = createBoxes({ pages });
    const painted = (): string[] => {
      const ids: string[] = [];
      const ctx = { save() {}, restore() {}, fillText: (id: string) => ids.push(id) } as unknown as CanvasRenderingContext2D;
      const hidesIds = new Set(doc.getEphemeralSnapshot("p1").flatMap((shown) => shown.hidesIds ?? []));
      schema.render(ctx, doc.getPageSnapshot("p1"), { hidesIds });
      return ids;
    };
    doc.ephemeral.set({ actorId: "local", pageId: "p1", kind: "transform", shapes: [box("a", { x: 4 })], hidesIds: ["a"] });
    expect(painted()).toEqual(["b"]);
    doc.ephemeral.clear("local");
    expect(painted()).toEqual(["b", "a"]);
  });
});
