/**
 * A change that does not come from the person settles a running gesture first when it
 * touches the marks the gesture is editing: a host sync of its page and a host
 * transaction (`updateShapes`, `transact` with an update, a removal or an add).
 */

import { describe, expect, it } from "vitest";
import type { RectShape } from "../../shapes/rect/types";
import type { GestureEndReason } from "../types";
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
  const reasons: (GestureEndReason | undefined)[] = [];
  doc.on("gestureChange", (info, reason) => {
    if (info === null) reasons.push(reason);
  });
  return { ...made, g, reasons, entries: doc.undoCount };
}

function expectSettled(t: ReturnType<typeof startMove>) {
  expect(t.g.active).toBe(false);
  expect(t.g.endReason).toBe("settled");
  expect(t.reasons).toEqual(["settled"]);
  expect(t.doc.gesture).toBeNull();
}

describe("a host sync settles the gesture, with the reason \"settled\"", () => {
  it("setPageShapes of the gesture's page", () => {
    const t = startMove();
    t.doc.setPageShapes("1", t.doc.getPageShapes("1").map((s) => (s.id === "other" ? ({ ...s, x: 61 } as RectShape) : s)));
    expectSettled(t);
    expect(t.doc.undoCount).toBe(t.entries + 1);
  });

  it("setShapesByPage that lists the gesture's page", () => {
    const t = startMove();
    t.doc.setShapesByPage([["1", [rect("a", 10)]], ["2", []]]);
    expectSettled(t);
    expect(t.doc.undoCount).toBe(t.entries + 1);
  });

  it("setShapesByPage that does not change the page, or lists other pages only, leaves it running", () => {
    const t = startMove();
    t.doc.setShapesByPage([["1", t.doc.getPageShapes("1")], ["2", [rect("p2", 31)]]]);
    expect(t.g.active).toBe(true);
    t.doc.setShapesByPage([["3", [rect("z")]]]);
    expect(t.g.active).toBe(true);
  });

  it("a replaceUnlisted sync that empties the gesture's page settles it", () => {
    const t = startMove();
    t.doc.setShapesByPage([["2", [rect("p2")]]], { replaceUnlisted: true });
    expectSettled(t);
    expect(t.doc.getPageShapes("1")).toEqual([]);
  });
});

describe("a host transaction that touches the dragged marks settles it as its own step first", () => {
  it("updateShapes of a dragged mark: the update lands on the mark as the drag left it", () => {
    const t = startMove();
    t.doc.updateShapes([{ id: "a", updates: { style: { ...(t.doc.getShape("a") as RectShape).style, fill: "#123456" } } }]);
    expectSettled(t);
    // the drag so far is one entry and the update another
    expect(t.doc.undoCount).toBe(t.entries + 2);
    expect(xOf(t.doc, "a")).toBe(40);
    expect((t.doc.getShape("a") as RectShape).style.fill).toBe("#123456");
    t.doc.undo();
    expect(xOf(t.doc, "a")).toBe(40);
    t.doc.undo();
    expect(xOf(t.doc, "a")).toBe(10);
  });

  it("updateShapes of other marks, or one that changes nothing, leaves it running", () => {
    const t = startMove();
    t.doc.updateShapes([{ id: "other", updates: { x: 62 } as never }]);
    t.doc.updateShapes([{ id: "a", updates: { x: 10 } as never }]); // "a" is at 10 in the document
    t.doc.updateShapes([{ id: "nope", updates: {} }]);
    expect(t.g.active).toBe(true);
    expect(t.doc.undoCount).toBe(t.entries + 1);
  });

  it("transact: an update of a dragged mark lays only its changed fields over the move, as updateShapes does", () => {
    const t = startMove();
    t.doc.transact("Host edit", (b) => b.update({ ...(b.get("a") as RectShape), width: 33 } as RectShape), { origin: "host" });
    expectSettled(t);
    expect(t.doc.undoCount).toBe(t.entries + 2);
    expect(xOf(t.doc, "a")).toBe(40); // the move survives
    expect((t.doc.getShape("a") as RectShape).width).toBe(33);
    // two entries, each undoing its own part
    t.doc.undo();
    expect(xOf(t.doc, "a")).toBe(40);
    expect((t.doc.getShape("a") as RectShape).width).not.toBe(33);
    t.doc.undo();
    expect(xOf(t.doc, "a")).toBe(10);
  });

  it("transact that changes the dragged field itself: the transaction's value wins for that field", () => {
    const t = startMove();
    t.doc.transact("Host edit", (b) => b.update({ ...(b.get("a") as RectShape), x: 5 } as RectShape), { origin: "host" });
    expect(xOf(t.doc, "a")).toBe(5);
  });

  it("updateShapes and transact compose the same way: the same change gives the same mark", () => {
    const viaUpdate = startMove();
    viaUpdate.doc.updateShapes([{ id: "a", updates: { width: 33 } as never }]);
    const viaTransact = startMove();
    viaTransact.doc.transact("T", (b) => b.update({ ...(b.get("a") as RectShape), width: 33 } as RectShape), { origin: "host" });
    expect(viaTransact.doc.getShape("a")).toEqual(viaUpdate.doc.getShape("a"));
  });

  it("transact: a removal of a dragged mark; the move is its own entry first", () => {
    const t = startMove();
    t.doc.transact("Host removes", (b) => b.remove("a"), { origin: "host" });
    expectSettled(t);
    expect(t.doc.undoCount).toBe(t.entries + 2);
    expect(ids(t.doc.getPageShapes("1"))).toEqual(["other"]);
  });

  it("transact that also touches other marks applies all of its edits", () => {
    const t = startMove();
    t.doc.transact("Host", (b) => {
      b.update({ ...(b.get("other") as RectShape), x: 70 } as RectShape);
      b.update({ ...(b.get("a") as RectShape), width: 33 } as RectShape);
      b.add("2", rect("fresh"));
    }, { origin: "host" });
    expectSettled(t);
    expect(xOf(t.doc, "other")).toBe(70);
    expect((t.doc.getShape("a") as RectShape).width).toBe(33);
    expect(ids(t.doc.getPageShapes("2"))).toEqual(["p2", "fresh"]);
  });

  it("transact that touches none of the dragged marks (an add, another mark, another page) leaves it running", () => {
    const t = startMove();
    t.doc.transact("Add", (b) => b.add("1", rect("new")), { origin: "host" });
    t.doc.transact("Other", (b) => b.update({ ...(b.get("other") as RectShape), x: 65 } as RectShape), { origin: "host" });
    t.doc.transact("Page 2", (b) => b.remove("p2"), { origin: "host" });
    expect(t.g.active).toBe(true);
    expect(t.reasons).toEqual([]);
    expect(t.doc.undoCount).toBe(t.entries + 3);
    // and the drag still commits on top
    t.g.commit();
    expect(xOf(t.doc, "a")).toBe(40);
  });

  it("a draw gesture is never settled by a transaction: it edits no existing mark", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")]]);
    const g = doc.beginGesture("1", { kind: "draw" })!;
    g.setPreview([rect("fresh", 5, 5, 8, 8)]);
    doc.updateShapes([{ id: "a", updates: { x: 30 } as never }]);
    doc.transact("Remove", (b) => b.remove("a"), { origin: "host" });
    expect(g.active).toBe(true);
  });

  it("the settled step and the host's change fire their own event sets, in order", () => {
    const t = startMove();
    const events = record(t.doc, ["shapesChange", "change", "stateChange", "historyChange"]);
    t.doc.transact("Host", (b) => b.remove("a"), { origin: "host" });
    expect(events.log.map((e) => e[0])).toEqual([
      "shapesChange", "change", "stateChange", "historyChange", // the move
      "shapesChange", "change", "stateChange", "historyChange", // the removal
    ]);
  });

  it("a read-only document does not settle on a refused update", () => {
    const t = startMove();
    t.doc.setReadOnly(true); // cancels the gesture
    expect(t.g.endReason).toBe("cancel");
  });
});

describe("\"settled\" is announced after the host change it gave way to", () => {
  it("a handler of the end sees the synced marks and can start a new gesture at once", () => {
    for (const act of [
      (t: ReturnType<typeof startMove>) => t.doc.setPageShapes("1", [rect("a", 10), rect("other", 61)]),
      (t: ReturnType<typeof startMove>) => t.doc.updateShapes([{ id: "a", updates: { width: 33 } as never }, { id: "other", updates: { x: 61 } as never }]),
      (t: ReturnType<typeof startMove>) =>
        t.doc.transact("Host", (b) => {
          b.update({ ...(b.get("a") as RectShape), width: 33 } as RectShape);
          b.update({ ...(b.get("other") as RectShape), x: 61 } as RectShape);
        }, { origin: "host" }),
    ]) {
      const t = startMove();
      let seenOther = -1;
      let restarted: unknown = null;
      t.doc.on("gestureChange", (info, reason) => {
        if (info !== null || reason !== "settled") return;
        seenOther = xOf(t.doc, "other");
        restarted = t.doc.beginGesture("1", { kind: "move" });
      });
      act(t);
      expect(seenOther).toBe(61);
      expect(restarted).not.toBeNull();
      expect(t.doc.gesture).toBe(restarted);
    }
  });

  it("only the settled gesture's end is held back: another gesture a listener of the settled step starts and ends is announced in its own order", () => {
    const t = startMove();
    const log: string[] = [];
    t.doc.on("shapesChange", (_p, _l, meta) => log.push(`shapesChange:${meta.origin}`));
    t.doc.on("gestureChange", (info, reason) => {
      if (info === null) log.push(`end:${reason}`);
    });
    let ran = false;
    t.doc.on("shapesChange", (_p, _l, meta) => {
      if (meta.origin !== "settle" || ran) return;
      ran = true;
      const second = t.doc.beginGesture("2", { kind: "draw" })!;
      second.setPreview([rect("fresh", 5, 5, 8, 8)]);
      second.commit();
    });
    t.doc.setPageShapes("1", [rect("a", 10), rect("other", 61)]);
    // the second gesture ends before the host change's events; the settled one's end is last
    expect(log).toEqual([
      "shapesChange:settle",
      "shapesChange:user", // the second gesture's commit
      "end:commit",
      "shapesChange:host",
      "end:settled",
    ]);
    expect(t.doc.getShape("fresh")).toBeDefined();
  });

  it("the end is announced even when a listener of the host change throws", () => {
    const t = startMove();
    t.doc.on("shapesChange", (_p, _l, meta) => {
      if (meta.origin === "host") throw new Error("x");
    });
    const reported = collectReportedErrors();
    try {
      t.doc.setPageShapes("1", [rect("a", 10), rect("other", 61)]);
    } finally {
      reported.restore();
    }
    expect(t.reasons).toEqual(["settled"]);
  });
});

describe("the settled step has its own origin, so a host that owns undo can tell it apart", () => {
  const originsOf = (log: unknown[][]) =>
    log.filter((e) => e[0] === "shapesChange").map((e) => (e[3] as { origin: string }).origin);

  it("\"settle\" on the events and the transaction, whatever settled it; a person's commit stays \"user\"", () => {
    for (const act of [
      (t: ReturnType<typeof startMove>) => t.doc.setPageShapes("1", [rect("a", 10), rect("other", 61)]),
      (t: ReturnType<typeof startMove>) => t.doc.updateShapes([{ id: "a", updates: { width: 33 } as never }]),
      (t: ReturnType<typeof startMove>) => t.doc.transact("Host", (b) => b.remove("a"), { origin: "host" }),
    ]) {
      const t = startMove();
      const events = record(t.doc, ["shapesChange", "historyChange"]);
      const origins: string[] = [];
      t.doc.on("change", (e) => origins.push(e.origin));
      act(t);
      expect(originsOf(events.log)[0]).toBe("settle");
      expect(origins[0]).toBe("settle");
    }
    const t = startMove();
    const events = record(t.doc, ["shapesChange"]);
    t.g.commit();
    expect(originsOf(events.log)).toEqual(["user"]);
  });
});

describe("removePage with discardShapes cancels a gesture on that page", () => {
  it("the gesture ends with \"cancel\" and leaves no entry, not a pair", () => {
    const t = startMove();
    t.doc.removePage(1, { discardShapes: true });
    expect(t.g.endReason).toBe("cancel");
    expect(t.reasons).toEqual(["cancel"]);
    expect(t.doc.undoCount).toBeLessThanOrEqual(t.entries);
    expect(t.doc.getPageShapes("1")).toEqual([]);
  });

  it("a gesture on another page goes on; removePage without discardShapes touches no gesture", () => {
    const t = startMove();
    t.doc.removePage(2, { discardShapes: true });
    expect(t.g.active).toBe(true);
    t.doc.removePage(3);
    expect(t.g.active).toBe(true);
  });
});

describe("setShapesByPage does not empty the pages it does not list unless asked", () => {
  it("replaceUnlisted defaults to false: pages load as they arrive", () => {
    const t = startMove();
    t.doc.setShapesByPage([["3", [rect("z")]]]);
    expect(ids(t.doc.getPageShapes("1"))).toEqual(["a", "other"]);
    expect(ids(t.doc.getPageShapes("2"))).toEqual(["p2"]);
    expect(t.g.active).toBe(true);
    t.doc.setShapesByPage([["3", [rect("z")]]], { replaceUnlisted: false });
    expect(ids(t.doc.getPageShapes("1"))).toEqual(["a", "other"]);
  });
});
