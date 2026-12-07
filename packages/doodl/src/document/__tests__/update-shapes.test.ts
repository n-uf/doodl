import { describe, expect, it } from "vitest";
import type { RectShape } from "../../shapes/rect/types";
import { addMarks, makeDoc, rect, record } from "./helpers";

type Doc = ReturnType<typeof makeDoc>["doc"];
/**
 * `Partial<DrawShape>` names only the fields every shape has, so a test that moves a
 * rect (`x`) needs a looser spelling of the same call.
 */
type LooseDoc = Doc & {
  updateShapes(
    updates: readonly { id: string; updates: Record<string, unknown> }[],
    options?: Parameters<Doc["updateShapes"]>[1]
  ): ReturnType<Doc["updateShapes"]>;
};

const x = (doc: Doc, id: string): number => (doc.getShape(id) as RectShape).x;

function setup() {
  const made = makeDoc();
  const doc = made.doc as LooseDoc;
  const clock = made.clock;
  addMarks(doc, [
    ["1", rect("a", 10)],
    ["1", rect("b", 40)],
    ["2", rect("c", 70)],
  ]);
  return { doc, clock, entries: doc.undoCount };
}

describe("updateShapes: several marks as one transaction", () => {
  it("changes marks on several pages as one history entry; one undo and one redo cover them", () => {
    const { doc, entries } = setup();
    const tx = doc.updateShapes([
      { id: "a", updates: { x: 11 } },
      { id: "c", updates: { x: 71 } },
    ]);
    expect(tx).not.toBeNull();
    expect(tx?.label).toBe("Update");
    expect(doc.undoCount).toBe(entries + 1);
    expect([x(doc, "a"), x(doc, "c")]).toEqual([11, 71]);

    expect(doc.undo()).toBe(true);
    expect([x(doc, "a"), x(doc, "c")]).toEqual([10, 70]);
    expect(doc.redo()).toBe(true);
    expect([x(doc, "a"), x(doc, "c")]).toEqual([11, 71]);
  });

  it("fires one shapesChange per touched page and one change, with the same transaction id", () => {
    const { doc } = setup();
    const events = record(doc, ["shapesChange", "change", "selectionChange"]);
    const tx = doc.updateShapes([
      { id: "a", updates: { x: 11 } },
      { id: "b", updates: { x: 41 } },
      { id: "c", updates: { x: 71 } },
    ]);
    expect(events.count("shapesChange")).toBe(2);
    expect(events.count("change")).toBe(1);
    expect(events.count("selectionChange")).toBe(0);
    for (const e of events.log.filter((e) => e[0] === "shapesChange")) {
      expect((e[3] as { transactionId: number }).transactionId).toBe(tx?.id);
    }
  });

  it("the selection stays", () => {
    const { doc } = setup();
    doc.select(["a", "b"]);
    const events = record(doc, ["selectionChange"]);
    doc.updateShapes([{ id: "a", updates: { x: 20 } }]);
    expect(doc.getSelection().ids).toEqual(["a", "b"]);
    expect(events.count("selectionChange")).toBe(0);
  });

  it("two updates of one id apply in order", () => {
    const { doc } = setup();
    doc.updateShapes([
      { id: "a", updates: { x: 20, y: 30 } },
      { id: "a", updates: { x: 25 } },
    ]);
    expect(doc.getShape("a")).toMatchObject({ x: 25, y: 30 });
    expect(doc.undo()).toBe(true);
    expect(doc.getShape("a")).toMatchObject({ x: 10, y: 10 });
  });

  it("skips an unknown id and still applies the rest", () => {
    const { doc } = setup();
    expect(doc.updateShapes([{ id: "nope", updates: { x: 1 } }, { id: "b", updates: { x: 45 } }])).not.toBeNull();
    expect(x(doc, "b")).toBe(45);
    expect(doc.getShape("nope")).toBeUndefined();
  });

  it("a call that changes nothing makes no entry and fires nothing", () => {
    const { doc, entries } = setup();
    const events = record(doc, ["shapesChange", "change", "historyChange"]);
    expect(doc.updateShapes([{ id: "a", updates: { x: 10 } }])).toBeNull();
    expect(doc.updateShapes([{ id: "nope", updates: { x: 10 } }])).toBeNull();
    expect(doc.updateShapes([])).toBeNull();
    expect(doc.undoCount).toBe(entries);
    expect(events.log).toEqual([]);
  });

  it("cannot change a mark's id, type or page", () => {
    const { doc } = setup();
    doc.updateShapes([
      { id: "a", updates: { id: "z", type: "ellipse", pageId: "3", x: 12 } as never },
    ]);
    expect(doc.getShape("z")).toBeUndefined();
    expect(doc.getShape("a")).toMatchObject({ type: "rect", pageId: "1", x: 12 });
    expect(doc.pageOf("a")).toBe("1");
  });

  it("a style update replaces the style object it names", () => {
    const { doc } = setup();
    const style = { ...(doc.getShape("a") as RectShape).style, fill: "#123456" };
    doc.updateShapes([{ id: "a", updates: { style } }]);
    expect((doc.getShape("a") as RectShape).style.fill).toBe("#123456");
  });

  it("an untracked mark changes without a history entry", () => {
    const doc = makeDoc().doc as LooseDoc;
    doc.setPageShapes("1", [rect("t", 5, 5, 10, 10, { behavior: "transient" })]);
    expect(doc.undoCount).toBe(0);
    const events = record(doc, ["shapesChange"]);
    doc.updateShapes([{ id: "t", updates: { x: 40 } }]);
    expect(x(doc, "t")).toBe(40);
    expect(doc.undoCount).toBe(0);
    expect(events.count("shapesChange")).toBe(1);
  });

  it("an update is a step when the mark before or after it is tracked, as in Doodl: un-tracking a mark is undoable", () => {
    const { doc, entries } = setup();
    // tracked -> untracked: a step
    doc.updateShapes([{ id: "a", updates: { behavior: "transient" } as never }]);
    expect(doc.undoCount).toBe(entries + 1);
    expect((doc.getShape("a") as { behavior?: string }).behavior).toBe("transient");
    // untracked -> untracked: none
    doc.updateShapes([{ id: "a", updates: { x: 33 } }]);
    expect(doc.undoCount).toBe(entries + 1);
    // undo brings the tracked mark back (the entry holds the mark as it was)
    expect(doc.undo()).toBe(true);
    expect((doc.getShape("a") as { behavior?: string }).behavior).not.toBe("transient");
    // untracked -> tracked: a step too
    doc.setPageShapes("1", [...doc.getPageShapes("1"), rect("t", 5, 5, 10, 10, { behavior: "transient" })]);
    const before = doc.undoCount;
    doc.updateShapes([{ id: "t", updates: { behavior: "normal" } as never }]);
    expect(doc.undoCount).toBe(before + 1);
  });

  it("is refused in a read-only document, and takes origin and label", () => {
    const { doc } = setup();
    doc.setReadOnly(true);
    expect(doc.updateShapes([{ id: "a", updates: { x: 1 } }])).toBeNull();
    expect(x(doc, "a")).toBe(10);
    doc.setReadOnly(false);
    const events = record(doc, ["shapesChange"]);
    const tx = doc.updateShapes([{ id: "a", updates: { x: 2 } }], { label: "Restyle", origin: "host" });
    expect(tx?.label).toBe("Restyle");
    expect((events.log[0]?.[3] as { origin: string }).origin).toBe("host");
  });

  it("an update that throws half-way changes nothing: no mark, no entry, no event", () => {
    const { doc, entries } = setup();
    const events = record(doc, ["shapesChange", "change", "historyChange", "stateChange"]);
    const bad = {
      id: "b",
      get updates(): Record<string, unknown> {
        throw new Error("getter");
      },
    };
    expect(() => doc.updateShapes([{ id: "a", updates: { x: 99 } }, bad as never])).toThrow("getter");
    expect(x(doc, "a")).toBe(10);
    expect(x(doc, "b")).toBe(40);
    expect(doc.undoCount).toBe(entries);
    expect(events.log).toEqual([]);
    // and the document still works
    expect(doc.updateShapes([{ id: "a", updates: { x: 12 } }])).not.toBeNull();
    expect(x(doc, "a")).toBe(12);
  });

  it("inside a transaction, a throwing update takes the whole transaction with it", () => {
    const { doc, entries } = setup();
    const bad = {
      id: "b",
      get updates(): Record<string, unknown> {
        throw new Error("getter");
      },
    };
    expect(() =>
      doc.transact("Both", (tx) => {
        tx.update({ ...(doc.getShape("a") as RectShape), x: 77 } as RectShape);
        doc.updateShapes([bad as never]);
      })
    ).toThrow("getter");
    expect(x(doc, "a")).toBe(10);
    expect(doc.undoCount).toBe(entries);
  });

  it("an id that is on two pages updates the first match (the page pageOf names)", () => {
    const doc = makeDoc().doc as LooseDoc;
    doc.setPageShapes("1", [rect("d", 5, 5, 10, 10, { behavior: "backdrop" })]);
    doc.setPageShapes("2", [rect("d", 5, 5, 10, 10, { behavior: "backdrop" })]);
    const first = doc.pageOf("d")!;
    doc.updateShapes([{ id: "d", updates: { x: 44 } }]);
    const other = first === "1" ? "2" : "1";
    expect((doc.getPageShapes(first)[0] as RectShape).x).toBe(44);
    expect((doc.getPageShapes(other)[0] as RectShape).x).toBe(5);
  });

  it("inside a transaction it joins that transaction", () => {
    const { doc, entries } = setup();
    doc.transact("Both", (tx) => {
      tx.update({ ...(doc.getShape("b") as RectShape), x: 50 } as RectShape);
      doc.updateShapes([{ id: "a", updates: { x: 15 } }]);
    });
    expect(doc.undoCount).toBe(entries + 1);
    expect([x(doc, "a"), x(doc, "b")]).toEqual([15, 50]);
  });
});
