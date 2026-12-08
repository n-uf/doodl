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

// The 6a reviewer's nit 2: during a gesture historyState() overlaid only canUndo/canRedo, so an open polygon
// still showed the label (and pages) of the last step. A take-back is no step and has no name: no label.
describe("historyState() during a gesture", () => {
  it("an open polygon: canUndo is true, no label, no redo, the gesture's page; afterwards the last step's own again", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")]]);
    expect(doc.historyState()).toEqual(expect.objectContaining({ canUndo: true, undoLabel: "Add", undoPageIds: ["1"] }));
    doc.undo();
    expect(doc.historyState()).toEqual(expect.objectContaining({ canRedo: true, redoLabel: "Add" }));
    const gesture = doc.beginGesture("1", { kind: "polygon", takeBack: () => true })!;
    expect(doc.historyState()).toEqual({
      canUndo: true,
      canRedo: false,
      undoLabel: null,
      redoLabel: null,
      undoPageIds: ["1"],
      redoPageIds: [],
    });
    gesture.cancel();
    expect(doc.historyState()).toEqual(expect.objectContaining({ canRedo: true, redoLabel: "Add", undoLabel: null }));
  });

  it("any other gesture: nothing to undo or redo and no label or page of the last step", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")], ["1", rect("b")]]);
    doc.undo();
    const gesture = doc.beginGesture("1", { kind: "drag" })!;
    expect(doc.historyState()).toEqual({
      canUndo: false,
      canRedo: false,
      undoLabel: null,
      redoLabel: null,
      undoPageIds: [],
      redoPageIds: [],
    });
    gesture.cancel();
    expect(doc.historyState()).toEqual(expect.objectContaining({ undoLabel: "Add", redoLabel: "Add" }));
  });

  it("it is the same object while nothing in it changes, as a snapshot must be", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")]]);
    const gesture = doc.beginGesture("1", { kind: "polygon", takeBack: () => true })!;
    expect(doc.historyState()).toBe(doc.historyState());
    gesture.cancel();
    expect(doc.historyState()).toBe(doc.historyState());
  });
});
