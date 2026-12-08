/**
 * Undo and redo during a gesture (engine stage 6a, item 1, and the owner's rule "Remove the last point",
 * 2026-12-07): the document is the gate.
 * - While a multi-click gesture (an open polygon) with a `takeBack` runs, `undo()` asks the gesture's owner to
 *   take back its last click; `canUndo()` is true; `redo()` is refused; no step is recorded.
 * - While any other gesture runs, undo and redo are refused and `canUndo()`/`canRedo()` say so.
 * - `historyChange` fires when a gesture's start or end changes those answers.
 */

import { describe, expect, it } from "vitest";
import { addMarks, makeDoc, record, rect } from "./helpers";

const P = { x: 10, y: 10 };

describe("undo during an open polygon (a multi-click gesture with takeBack)", () => {
  it("a polygon opens: canUndo is true and one historyChange says so; it closes: one more, with its step", () => {
    const { doc } = makeDoc();
    const events = record(doc, ["historyChange"]);
    const gesture = doc.beginGesture("1", { kind: "polygon", takeBack: () => true })!;
    expect(doc.canUndo()).toBe(true);
    expect(doc.canRedo()).toBe(false);
    expect(events.log).toEqual([["historyChange", expect.objectContaining({ canUndo: true, canRedo: false })]]);
    gesture.addPoint(P);
    gesture.addPoint({ x: 50, y: 10 });
    gesture.addPoint({ x: 30, y: 40 });
    expect(gesture.commit()).not.toBeNull();
    expect(doc.gesture).toBeNull();
    // the closed polygon is the step to undo
    expect(events.count("historyChange")).toBe(2);
    expect(events.log[1]).toEqual(["historyChange", expect.objectContaining({ canUndo: true, canRedo: false })]);
    expect(doc.undo()).toBe(true);
    expect(doc.getAllShapes()).toEqual([]);
  });

  it("undo asks the gesture's owner to take back a click, records no step and leaves redo alone", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")], ["1", rect("b")]]);
    doc.undo();
    expect(doc.canRedo()).toBe(true);
    let asked = 0;
    const gesture = doc.beginGesture("1", { kind: "polygon", takeBack: () => (asked++, true) })!;
    expect(doc.canRedo()).toBe(false);
    expect(doc.redo()).toBe(false);
    expect(doc.undo()).toBe(true);
    expect(asked).toBe(1);
    expect(doc.getAllShapes().map((s) => s.id)).toEqual(["a"]);
    gesture.cancel();
    // the history is as it was: b can still be redone
    expect(doc.canRedo()).toBe(true);
    expect(doc.redo()).toBe(true);
    expect(doc.getAllShapes().map((s) => s.id)).toEqual(["a", "b"]);
  });

  it("read-only refuses the take-back", () => {
    const { doc } = makeDoc();
    let asked = 0;
    doc.beginGesture("1", { kind: "polygon", takeBack: () => (asked++, true) });
    doc.setReadOnly(true);
    expect(doc.undo()).toBe(false);
    expect(asked).toBe(0);
  });
});

describe("undo during any other gesture", () => {
  it("is refused: canUndo and canRedo are false while it runs, and historyChange tells its start and end", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")], ["1", rect("b")]]);
    doc.undo();
    const events = record(doc, ["historyChange"]);
    const gesture = doc.beginGesture("1", { kind: "drag" })!;
    expect(doc.canUndo()).toBe(false);
    expect(doc.canRedo()).toBe(false);
    expect(doc.undo()).toBe(false);
    expect(doc.redo()).toBe(false);
    expect(doc.getAllShapes().map((s) => s.id)).toEqual(["a"]);
    expect(events.log).toEqual([["historyChange", expect.objectContaining({ canUndo: false, canRedo: false })]]);
    gesture.cancel();
    expect(doc.canUndo()).toBe(true);
    expect(doc.canRedo()).toBe(true);
    expect(events.log).toEqual([
      ["historyChange", expect.objectContaining({ canUndo: false, canRedo: false })],
      ["historyChange", expect.objectContaining({ canUndo: true, canRedo: true })],
    ]);
  });

  it("a polygon without takeBack cannot be undone while open", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")]]);
    doc.beginGesture("1", { kind: "polygon" });
    expect(doc.canUndo()).toBe(false);
    expect(doc.undo()).toBe(false);
    expect(doc.getAllShapes()).toHaveLength(1);
  });

  it("with nothing to undo, a gesture's start and end fire no historyChange", () => {
    const { doc } = makeDoc();
    const events = record(doc, ["historyChange"]);
    doc.beginGesture("1", { kind: "drag" })!.cancel();
    expect(events.log).toEqual([]);
  });
});
