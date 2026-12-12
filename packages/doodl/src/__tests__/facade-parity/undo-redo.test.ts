// @vitest-environment jsdom
/**
 * Facade parity, part 4: undo and redo, and the patch rule.
 *
 * A step holds the PATCHES of the shapes it changed (n-uf/doodl#95, section 8.1
 * "Undo", and 8.2 item 1), so:
 *
 *   - an undo restores the selection from before the step, a redo the one after;
 *   - an undo reverts only its own step: what the host changed outside the
 *     history since (a `setShapes`, an `importJSON`) stays;
 *   - shapes that are not tracked (backdrop, search highlights) make no step and
 *     keep their place.
 *
 * Other undo
 * pins that already exist: one step per drag, none for a click, Escape/`setTool`
 * cancels, `canUndo` false while the pointer is down (`doodl-transform-undo`);
 * `updateShapes` as one step (`doodl-update-shapes`); one step per erase
 * (`text-highlight-erase`); one step per drawing (`draw-shapes.test.ts`).
 */

import { describe, expect, test } from "vitest";
import {
  addTwoRects,
  dblclick,
  down,
  hover,
  make,
  press,
  shape,
  tap,
  up,
  useRig,
} from "./harness";

useRig();

const ids = (doodl: ReturnType<typeof make>["doodl"]): string[] => doodl.getAllShapes().map((s) => s.id);
const rect = (id: string, x = 10): never => ({ id, type: "rect", x, y: 10, width: 20, height: 20, style: {} }) as never;

describe("what makes an undo step", () => {
  test("addShape, removeShape, deleteSelected, clearAll and updateShapes each make one; selecting and tool changes make none", () => {
    const { doodl } = make();
    const steps = (): number => {
      let n = 0;
      const snapshot = doodl.getAllShapes();
      while (doodl.undo()) n++;
      // put it all back for the next count
      while (doodl.redo());
      expect(doodl.getAllShapes()).toEqual(snapshot);
      return n;
    };
    doodl.addShape(rect("a"));
    expect(steps()).toBe(1);
    doodl.addShape(rect("b", 100));
    expect(steps()).toBe(2);
    doodl.updateShapes([{ id: "a", updates: { x: 60 } as never }]);
    expect(steps()).toBe(3);
    doodl.select(["a"]);
    doodl.selectAll();
    doodl.deselectAll();
    doodl.setTool("rect");
    doodl.setTool("select");
    doodl.setStyle({ stroke: "#000" });
    expect(steps()).toBe(3);
    doodl.removeShape("b");
    expect(steps()).toBe(4);
    doodl.select(["a"]);
    doodl.deleteSelected();
    expect(steps()).toBe(5);
    doodl.addShape(rect("c"));
    doodl.clearAll();
    expect(steps()).toBe(7);
  });

  test("setShapes, setState, importJSON, setShapesByBehavior and clearShapesByBehavior make none", () => {
    const { doodl } = make();
    doodl.setShapes([rect("a")]);
    doodl.setState({ version: 1, shapes: [rect("b")] });
    doodl.importJSON(JSON.stringify({ shapes: [rect("c")] }));
    doodl.setShapesByBehavior("backdrop", [rect("d")]);
    doodl.clearShapesByBehavior("backdrop");
    expect(doodl.canUndo()).toBe(false);
  });

  test("a text edit through updateShape is one step and keeps the selection", () => {
    const { doodl } = make();
    doodl.addShape({
      id: "t",
      type: "text",
      text: "one",
      x: 10,
      y: 10,
      fontSize: 16,
      fontFamily: "sans-serif",
      style: { fill: "#000" },
    } as never);
    doodl.select(["t"]);
    doodl.clearHistory();
    doodl.updateShape("t", { text: "two" } as never);
    expect(doodl.getSelectedIds()).toEqual(["t"]);
    expect(shape(doodl, "t").text).toBe("two");
    expect(doodl.undo()).toBe(true);
    expect(shape(doodl, "t").text).toBe("one");
    expect(doodl.canUndo()).toBe(false);
  });

  test("the history keeps the last 50 steps", () => {
    const { doodl } = make();
    for (let i = 0; i < 60; i++) doodl.addShape(rect(`r${i}`));
    let undone = 0;
    while (doodl.undo()) undone++;
    expect(undone).toBe(50);
    expect(doodl.getAllShapes()).toHaveLength(10);
  });
});

describe("undo and redo", () => {
  test("undo and redo return whether they did anything", () => {
    const { doodl } = make();
    expect(doodl.undo()).toBe(false);
    expect(doodl.redo()).toBe(false);
    doodl.addShape(rect("a"));
    expect(doodl.undo()).toBe(true);
    expect(doodl.undo()).toBe(false);
    expect(doodl.redo()).toBe(true);
    expect(doodl.redo()).toBe(false);
    expect(ids(doodl)).toEqual(["a"]);
  });

  test("canUndo and canRedo follow, and a new step clears the redo stack", () => {
    const { doodl } = make();
    doodl.addShape(rect("a"));
    doodl.addShape(rect("b", 100));
    doodl.undo();
    expect([doodl.canUndo(), doodl.canRedo()]).toEqual([true, true]);
    doodl.addShape(rect("c", 200));
    expect([doodl.canUndo(), doodl.canRedo()]).toEqual([true, false]);
    expect(ids(doodl)).toEqual(["a", "c"]);
  });

  test("what the events of an undo and a redo carry", () => {
    const { doodl, log } = make();
    doodl.addShape(rect("a"));
    log.clear();
    doodl.undo();
    expect(log.events).toEqual([
      { name: "shapesChange", ids: [] },
      { name: "stateChange", ids: [] },
      { name: "historyChange", canUndo: false, canRedo: true },
    ]);
    log.clear();
    doodl.redo();
    expect(log.events).toEqual([
      { name: "shapesChange", ids: ["a"] },
      { name: "stateChange", ids: ["a"] },
      { name: "historyChange", canUndo: true, canRedo: false },
    ]);
  });

  test("a step fires historyChange; clearHistory fires it with both false", () => {
    const { doodl, log } = make();
    doodl.addShape(rect("a"));
    // (historyChange comes after shapesChange and stateChange)
    expect(log.events[2]).toEqual({ name: "historyChange", canUndo: true, canRedo: false });
    log.clear();
    doodl.clearHistory();
    expect(log.events).toEqual([{ name: "historyChange", canUndo: false, canRedo: false }]);
    expect(doodl.canUndo()).toBe(false);
    expect(ids(doodl)).toEqual(["a"]);
  });

  test("a read-only instance cannot undo or redo, by call or by key, whatever the history holds", () => {
    const { doodl } = make();
    doodl.addShape(rect("a"));
    doodl.setReadOnly(true);
    expect(doodl.undo()).toBe(false);
    expect(press(document.body, "z", { ctrlKey: true })).toBe(false);
    expect(ids(doodl)).toEqual(["a"]);
    doodl.setReadOnly(false);
    expect(doodl.undo()).toBe(true);
  });

});

/**
 * Undo while a polygon is open (owner, 2026-12-07, "Remove the last point"): it takes back
 * the polygon's last point, dropping it on the first, with no step and redo left alone.
 */
describe("undo while a polygon is open", () => {
  const pointsOf = (doodl: ReturnType<typeof make>["doodl"], id: string): unknown =>
    (shape(doodl, id) as unknown as { points: unknown }).points;

  test("three clicks, then Ctrl+Z: the polygon goes on from the first two", () => {
    const { doodl, canvas } = make();
    doodl.addShape(rect("a", 300));
    doodl.setTool("polygon");
    tap(canvas, 20, 20);
    tap(canvas, 120, 20);
    tap(canvas, 120, 90);
    expect(press(document.body, "z", { ctrlKey: true })).toBe(true);
    tap(canvas, 60, 100);
    dblclick(canvas, 60, 100);
    const polygon = doodl.getShapes().find((s) => s.type === "polygon")!;
    expect(pointsOf(doodl, polygon.id)).toEqual([{ x: 20, y: 20 }, { x: 120, y: 20 }, { x: 60, y: 100 }]);
    // Ctrl+Z took a point, not the rect
    expect(ids(doodl).includes("a")).toBe(true);
  });

  test("Ctrl+Z on the first point drops the polygon and records no step; redo is left alone", () => {
    const { doodl, canvas } = make();
    doodl.addShape(rect("a"));
    doodl.addShape(rect("b", 300));
    doodl.undo(); // b can be redone
    doodl.setTool("polygon");
    tap(canvas, 20, 100);
    expect(doodl.canRedo()).toBe(false);
    expect(doodl.redo()).toBe(false);
    expect(press(document.body, "z", { ctrlKey: true })).toBe(true);
    expect(ids(doodl)).toEqual(["a"]);
    expect(doodl.canUndo()).toBe(true);
    expect(doodl.canRedo()).toBe(true);
    // the polygon is gone: the next tap starts a new one, and undo is the history's again
    expect(doodl.undo()).toBe(true);
    expect(ids(doodl)).toEqual([]);
  });

  test("after the polygon is closed, Ctrl+Z undoes it as one step", () => {
    const { doodl, canvas } = make({ initialTool: "polygon" });
    tap(canvas, 20, 20);
    tap(canvas, 120, 20);
    tap(canvas, 120, 90);
    dblclick(canvas, 120, 90);
    expect(doodl.getShapes()).toHaveLength(1);
    expect(press(document.body, "z", { ctrlKey: true })).toBe(true);
    expect(doodl.getShapes()).toEqual([]);
    expect(doodl.canUndo()).toBe(false);
  });

  test("canUndo() is true while the polygon has a point, and historyChange says when that changes", () => {
    const { doodl, canvas, log } = make({ initialTool: "polygon" });
    tap(canvas, 20, 20);
    expect(doodl.canUndo()).toBe(true);
    expect(log.events).toEqual([{ name: "historyChange", canUndo: true, canRedo: false }]);
    tap(canvas, 120, 20);
    expect(doodl.undo()).toBe(true);
    expect(doodl.canUndo()).toBe(true);
    expect(doodl.undo()).toBe(true);
    // the first point taken back: the polygon is gone, nothing to undo, and historyChange says so
    expect(doodl.canUndo()).toBe(false);
    expect(log.events).toEqual([
      { name: "historyChange", canUndo: true, canRedo: false },
      { name: "historyChange", canUndo: false, canRedo: false },
    ]);
    expect(doodl.getShapes()).toEqual([]);
  });

  // The page-aware review of 6a, nit 1: with the button down on a polygon click `canUndo()` said true and
  // `undo()` refused (the click being placed is not taken back under the press). They agree now: false while
  // it is down, and true again when the click is placed.
  test("while the mouse is down on a polygon click canUndo() and undo() agree (false); after it, a point is taken back", () => {
    const { doodl, canvas } = make({ initialTool: "polygon" });
    // the first click
    hover(canvas, 20, 20);
    down(canvas, 20, 20);
    expect(doodl.canUndo()).toBe(false);
    expect(doodl.undo()).toBe(false);
    up(20, 20);
    expect(doodl.canUndo()).toBe(true);
    tap(canvas, 120, 20);
    // a later click
    hover(canvas, 120, 90);
    down(canvas, 120, 90);
    expect(doodl.canUndo()).toBe(false);
    expect(doodl.canRedo()).toBe(false);
    expect(doodl.undo()).toBe(false);
    up(120, 90);
    expect(doodl.canUndo()).toBe(true);
    expect(doodl.undo()).toBe(true);
  });

  test("a polygon opens: canUndo and one historyChange; it closes: its step, one more", () => {
    const { doodl, canvas, log } = make({ initialTool: "polygon" });
    tap(canvas, 20, 20);
    expect(doodl.canUndo()).toBe(true);
    expect(log.names().filter((n) => n === "historyChange")).toHaveLength(1);
    tap(canvas, 120, 20);
    tap(canvas, 120, 90);
    dblclick(canvas, 120, 90);
    expect(doodl.getShapes()).toHaveLength(1);
    expect(doodl.canUndo()).toBe(true);
    expect(log.names().filter((n) => n === "historyChange")).toHaveLength(2);
  });
});

describe("the patch rule", () => {
  // (section 8.1 "Undo", 13.1 Q6)
  test("undo restores the selection from before the step, redo the one after it; selectionChange only when it changed", () => {
    const { doodl, log } = make();
    addTwoRects(doodl);
    doodl.select(["a"]);
    doodl.updateShapes([{ id: "a", updates: { x: 60 } as never }]); // the step: selection before = ["a"]
    doodl.select(["b"]);
    log.clear();
    doodl.undo();
    expect(doodl.getSelectedIds()).toEqual(["a"]);
    expect(log.events.filter((e) => e.name === "selectionChange")).toEqual([{ name: "selectionChange", ids: ["a"] }]);
    doodl.select(["b"]);
    doodl.redo();
    expect(doodl.getSelectedIds()).toEqual(["a"]);
    // when the selection is the same before and after, no selectionChange
    doodl.select(["a"]);
    log.clear();
    doodl.undo();
    expect(doodl.getSelectedIds()).toEqual(["a"]);
    expect(log.count("selectionChange")).toBe(0);
  });

  // (section 8.1 "Undo: host edits made outside history stay", 13.1 Q6), three tests
  test("undo reverts only its own step: a host's setShapes made since stays; redo puts the step back and keeps it", () => {
    const { doodl } = make();
    addTwoRects(doodl);
    doodl.updateShapes([{ id: "a", updates: { x: 60 } as never }]); // step
    doodl.setShapes([...doodl.getAllShapes(), rect("host", 300)]);
    expect(doodl.undo()).toBe(true);
    expect(ids(doodl)).toEqual(["a", "b", "host"]);
    expect(shape(doodl, "a").x).toBe(50);
    expect(doodl.redo()).toBe(true);
    expect(ids(doodl)).toEqual(["a", "b", "host"]);
    expect(shape(doodl, "a").x).toBe(60);
  });

  test("an importJSON after a step stays when that step is undone", () => {
    const { doodl } = make();
    doodl.addShape(rect("a"));
    doodl.importJSON(JSON.stringify({ shapes: [rect("loaded", 200)] }));
    expect(ids(doodl)).toEqual(["loaded"]);
    doodl.undo(); // the step's own patch (the add of "a") has nothing left to remove
    expect(ids(doodl)).toEqual(["loaded"]);
  });

  test("a host edit of another shape's fields after a step survives the undo of the step", () => {
    const { doodl } = make();
    addTwoRects(doodl);
    doodl.updateShapes([{ id: "b", updates: { x: 120 } as never }]); // step
    doodl.setShapes(doodl.getAllShapes().map((s) => (s.id === "a" ? ({ ...s, x: 90 } as never) : s))); // host edit, no step
    doodl.undo();
    expect(shape(doodl, "a").x).toBe(90); // the host's edit stays
    expect(shape(doodl, "b").x).toBe(200); // the step is reverted
  });

  test("setShapes, setState and importJSON leave the history alone: the steps stay, and so does the redo stack", () => {
    const { doodl } = make();
    doodl.addShape(rect("a"));
    doodl.addShape(rect("b", 100));
    doodl.undo();
    expect([doodl.canUndo(), doodl.canRedo()]).toEqual([true, true]);
    doodl.setShapes([rect("x")]);
    doodl.importJSON(JSON.stringify({ shapes: [rect("y")] }));
    expect([doodl.canUndo(), doodl.canRedo()]).toEqual([true, true]);
  });

  // (section 14 item 6): an untracked add records no step, and undo never rebuilds the list, so the z-order is kept
  test("adding an untracked shape makes no step, and undo keeps the order of the shapes", () => {
    const { doodl } = make();
    doodl.addShape(rect("a"));
    doodl.addShape({ id: "found", type: "rect", x: 200, y: 200, width: 10, height: 10, style: {}, behavior: "backdrop" } as never);
    doodl.addShape(rect("b", 100));
    expect(ids(doodl)).toEqual(["a", "found", "b"]);
    let steps = 0;
    expect(doodl.undo()).toBe(true); // the add of "b"
    steps++;
    expect(ids(doodl)).toEqual(["a", "found"]); // order kept: untracked shapes are not moved to the front
    expect(doodl.undo()).toBe(true); // the add of "a"
    steps++;
    expect(ids(doodl)).toEqual(["found"]);
    expect(doodl.canUndo()).toBe(false); // no empty step for "found"
    expect(steps).toBe(2);
    // section 15 item 4: the untracked shape stays in place through undo and redo; a redone add goes back to the
    // index its patch recorded (the first add: index 0). Which list "index" counts is not pinned for the later one.
    expect(doodl.redo()).toBe(true);
    expect(ids(doodl)).toEqual(["a", "found"]);
    expect(doodl.redo()).toBe(true);
    expect(ids(doodl)).toContain("found");
    expect(ids(doodl).indexOf("a")).toBe(0);
    expect(ids(doodl).indexOf("b")).toBeGreaterThan(0);
    expect(doodl.redo()).toBe(false);
  });

  // (section 15 item 4), for tracked marks
  test("a redone add and an undone removal go back to the index their patch recorded, clamped to the list's length", () => {
    const { doodl } = make();
    doodl.addShape(rect("a"));
    doodl.addShape(rect("b", 100)); // recorded at index 1
    doodl.setShapes([rect("a"), rect("b", 100), rect("host", 300)]); // a host edit, no step
    doodl.undo(); // the add of "b" is reverted
    expect(ids(doodl)).toEqual(["a", "host"]);
    doodl.redo();
    expect(ids(doodl)).toEqual(["a", "b", "host"]); // back at index 1, not at the end

    doodl.removeShape("a"); // recorded at index 0
    doodl.setShapes([rect("b", 100), rect("host", 300), rect("late", 200)]);
    doodl.undo(); // "a" is put back at index 0
    expect(ids(doodl)).toEqual(["a", "b", "host", "late"]);

    // clamped: the recorded index is past the end of what is left
    doodl.removeShape("late"); // recorded at index 3
    doodl.setShapes([rect("a"), rect("b", 100)]);
    doodl.undo(); // "late" goes to min(3, 2)
    expect(ids(doodl)).toEqual(["a", "b", "late"]);
  });

  test("the history is of tracked shapes only: a drawing's undo does not remove a backdrop shape added since", () => {
    const { doodl } = make();
    doodl.addShape(rect("a"));
    doodl.setShapesByBehavior("backdrop", [{ id: "hit", type: "rect", x: 1, y: 1, width: 5, height: 5, style: {} } as never]);
    doodl.undo();
    expect(ids(doodl)).toEqual(["hit"]);
  });
});
