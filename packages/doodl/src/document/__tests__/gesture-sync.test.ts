import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { RectShape } from "../../shapes/rect/types";
import { addMarks, collectReportedErrors, ids, makeDoc, rect, record } from "./helpers";

const xOf = (doc: ReturnType<typeof makeDoc>["doc"], id: string): number =>
  (doc.getShape(id) as RectShape).x;

function startMove() {
  const made = makeDoc();
  const { doc } = made;
  addMarks(doc, [["1", rect("a", 10)], ["1", rect("other", 60)], ["2", rect("p2", 30)]]);
  doc.select(["a"]);
  const g = doc.beginGesture("1", { kind: "move" })!;
  g.setPreview([{ ...(doc.getShape("a") as RectShape), x: 40 } as RectShape]);
  return { ...made, g };
}

/** A host's list for page 1: "other" changed, "a" where the move leaves it. */
function hostList(doc: ReturnType<typeof makeDoc>["doc"]) {
  return doc.getPageShapes("1").map((s) => {
    if (s.id === "other") return { ...s, x: 61 } as RectShape;
    if (s.id === "a") return { ...s, x: 40 } as RectShape;
    return s;
  });
}

let reported: ReturnType<typeof collectReportedErrors>;
beforeEach(() => {
  reported = collectReportedErrors();
});
afterEach(() => {
  reported.restore();
});

describe("a host sync during a gesture commits the gesture first, as its own step", () => {
  it("commits the move so far as its own entry, then applies the sync", () => {
    const { doc, g } = startMove();
    const entries = doc.undoCount;
    const events = record(doc, ["gestureChange", "shapesChange"]);

    // the host list: "other" changed, and "a" where the gesture has it
    const list = hostList(doc);
    expect(doc.setPageShapes("1", list)).toBe(true);

    // the gesture is over, and its entry is its own: the sync made none
    expect(g.active).toBe(false);
    expect(doc.gesture).toBeNull();
    expect(doc.undoCount).toBe(entries + 1);
    expect(doc.historyState().undoLabel).toBe("Move");
    // in this order: its commit (its own origin "settle", not the person's "user"), then the
    // sync (host, no transaction), and last the gesture's end, so a view that restarts the
    // drag from its handler sees the synced marks
    expect(events.log.map((e) => [e[0], (e[3] as { origin?: string } | undefined)?.origin ?? null])).toEqual([
      ["shapesChange", "settle"],
      ["shapesChange", "host"],
      ["gestureChange", null],
    ]);
    const metas = events.log.filter((e) => e[0] === "shapesChange").map((e) => e[3] as { transactionId: number | null });
    expect(metas[0]?.transactionId).not.toBeNull();
    expect(metas[1]?.transactionId).toBeNull();
    // the host's list is what the page holds after it
    expect(xOf(doc, "other")).toBe(61);
    expect(xOf(doc, "a")).toBe(40);
  });

  it("the committed move is what a later undo takes back, not the sync", () => {
    const { doc } = startMove();
    doc.setPageShapes("1", hostList(doc));
    expect(doc.undo()).toBe(true);
    expect(xOf(doc, "a")).toBe(10);
    // the host's edit is not in the history: undo leaves it
    expect(xOf(doc, "other")).toBe(61);
  });

  it("the host's list is what the page holds afterwards, even one that is behind the gesture", () => {
    const { doc } = startMove();
    const entries = doc.undoCount;
    // "a" as it was before the move: the move is committed, then this list wins
    doc.setPageShapes("1", doc.getPageShapes("1").map((s) => (s.id === "other" ? { ...s, x: 61 } : s)));
    expect(doc.undoCount).toBe(entries + 1);
    expect(xOf(doc, "a")).toBe(10);
    expect(xOf(doc, "other")).toBe(61);
  });

  it("a sync that removes the marks the gesture was moving leaves no entry for them: it ends settled, nothing to undo", () => {
    const { doc, g } = startMove();
    const entries = doc.undoCount;
    const events = record(doc, ["shapesChange"]);
    doc.setPageShapes("1", []);
    expect(g.active).toBe(false);
    expect(g.endReason).toBe("settled");
    expect(doc.undoCount).toBe(entries); // no empty step, no step for a mark that is gone
    expect(ids(doc.getPageShapes("1"))).toEqual([]);
    expect(events.log.map((e) => (e[3] as { origin: string }).origin)).toEqual(["host"]);
  });

  it("a sync that removes some of the gesture's marks commits the move of the others", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a", 10)], ["1", rect("b", 60)]]);
    const g = doc.beginGesture("1", { kind: "move" })!;
    g.setPreview([
      { ...(doc.getShape("a") as RectShape), x: 40 } as RectShape,
      { ...(doc.getShape("b") as RectShape), x: 90 } as RectShape,
    ]);
    const entries = doc.undoCount;
    doc.setPageShapes("1", [{ ...(doc.getShape("b") as RectShape), x: 90 } as RectShape]);
    expect(doc.undoCount).toBe(entries + 1);
    expect(ids(doc.getPageShapes("1"))).toEqual(["b"]);
    expect(xOf(doc, "b")).toBe(90);
    doc.undo();
    expect(xOf(doc, "b")).toBe(60);
  });

  it("an error from a listener of the settled step does not stop the sync", () => {
    const { doc } = startMove();
    doc.on("shapesChange", (_p, _s, meta) => {
      if (meta.origin === "settle") throw new Error("boom");
    });
    doc.setPageShapes("1", hostList(doc));
    expect(xOf(doc, "other")).toBe(61);
    expect((reported.errors[0] as Error).message).toBe("boom");
  });

  it("a sync of another page leaves the gesture running", () => {
    const { doc, g } = startMove();
    const entries = doc.undoCount;
    doc.setPageShapes("2", [rect("p2", 31)]);
    expect(g.active).toBe(true);
    expect(doc.gesture).toBe(g);
    expect(doc.undoCount).toBe(entries);
    g.commit();
    expect(xOf(doc, "a")).toBe(40);
    expect(doc.undoCount).toBe(entries + 1);
  });

  it("a sync that changes nothing leaves the gesture running", () => {
    const { doc, g } = startMove();
    const events = record(doc, ["gestureChange", "shapesChange"]);
    expect(doc.setPageShapes("1", doc.getPageShapes("1"))).toBe(false);
    expect(g.active).toBe(true);
    expect(events.log).toEqual([]);
  });

  it("a gesture that only adds a mark (a draw) goes on through a sync: it has no change to settle", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a", 10)]]);
    const entries = doc.undoCount;
    const g = doc.beginGesture("1", { kind: "draw" })!;
    g.setPreview([rect("fresh", 5, 5, 8, 8)]);
    expect(doc.setPageShapes("1", [rect("a", 12)])).toBe(true);
    expect(g.active).toBe(true);
    g.commit();
    expect(ids(doc.getPageShapes("1")).sort()).toEqual(["a", "fresh"]);
    expect(doc.undoCount).toBe(entries + 1);
  });

  it("a polygon under way goes on through a sync", () => {
    const { doc } = makeDoc();
    const g = doc.beginGesture("1", { kind: "polygon", multiClick: true })!;
    g.addPoint({ x: 1, y: 1 });
    g.addPoint({ x: 30, y: 1 });
    expect(doc.setPageShapes("1", [rect("x", 50)])).toBe(true);
    expect(g.active).toBe(true);
    g.addPoint({ x: 30, y: 30 });
    expect(g.commit()).not.toBeNull();
    expect(doc.getPageShapes("1")).toHaveLength(2);
  });
});
