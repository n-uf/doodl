// @vitest-environment jsdom
/**
 * Facade parity, part 4: undo and redo, and the snapshot rule.
 *
 * Today the history holds WHOLE-LIST SNAPSHOTS of the tracked shapes. Everything
 * odd about undo follows from that, and the ruling (n-uf/doodl#95, section 8.1
 * "Undo", and 8.2 item 1) changes it to patches on purpose:
 *
 *   - an undo or a redo CLEARS the selection;
 *   - an undo restores the tracked shapes exactly as they were in the snapshot,
 *     so it OVERWRITES what the host changed outside the history since (a
 *     `setShapes`, an `importJSON`): the host's edit is lost, and comes back
 *     with a redo;
 *   - shapes that are not tracked (backdrop, search highlights) are kept.
 *
 * Stage 0b (RULED.md) wrote the ruled rule next to each test marked `TODAY`
 * (`RULED`, as `test.fails` until stage 6 flips it; undo restores the selection
 * from before, keeps edits made outside history, an untracked add is no step);
 * the TODAY ones retire at stage 6, the rest of this file must stay green through the swap. Other undo
 * pins that already exist: one step per drag, none for a click, Escape/`setTool`
 * cancels, `canUndo` false while the pointer is down (`doodl-transform-undo`);
 * `updateShapes` as one step (`doodl-update-shapes`); one step per erase
 * (`text-highlight-erase`); one step per drawing (`draw-shapes.test.ts`).
 */

import { describe, expect, test } from "vitest";
import {
  addTwoRects,
  byEngine,
  dblclick,
  down,
  flipsAt6,
  hover,
  legacyOnly,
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

  // TODAY. Retires at stage 6 (the facade swap): the ruled event order is applied-and-recorded first, then
  // shapesChange, stateChange, selectionChange (only if it changed), historyChange (only if it changed); see
  // `event-order-ruled.test.ts` and RULED.md.
  legacyOnly("TODAY (retires at stage 6): each undo fires historyChange first, then shapesChange, selectionChange and stateChange", () => {
    const { doodl, log } = make();
    doodl.addShape(rect("a"));
    log.clear();
    doodl.undo();
    expect(log.events).toEqual([
      { name: "historyChange", canUndo: false, canRedo: true },
      { name: "shapesChange", ids: [] },
      { name: "selectionChange", ids: [] },
      { name: "stateChange", ids: [] },
    ]);
    log.clear();
    doodl.redo();
    expect(log.events).toEqual([
      { name: "historyChange", canUndo: true, canRedo: false },
      { name: "shapesChange", ids: ["a"] },
      { name: "selectionChange", ids: [] },
      { name: "stateChange", ids: ["a"] },
    ]);
  });

  test("a step fires historyChange; clearHistory fires it with both false", () => {
    const { doodl, log } = make();
    doodl.addShape(rect("a"));
    // (ruled order: historyChange comes after shapesChange and stateChange)
    expect(log.events[byEngine(0, 2)]).toEqual({ name: "historyChange", canUndo: true, canRedo: false });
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
 * Undo while a polygon is open (owner, 2026-12-07, "Remove the last point"): the facade takes
 * back the polygon's last point, dropping it on the first, with no step and redo left alone;
 * the old class undid the step before the polygon and kept the polygon.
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
    expect(pointsOf(doodl, polygon.id)).toEqual(
      byEngine(
        [{ x: 20, y: 20 }, { x: 120, y: 20 }, { x: 120, y: 90 }, { x: 60, y: 100 }],
        [{ x: 20, y: 20 }, { x: 120, y: 20 }, { x: 60, y: 100 }]
      )
    );
    // the facade's Ctrl+Z took a point, not the rect
    expect(ids(doodl).includes("a")).toBe(byEngine(false, true));
  });

  test("Ctrl+Z on the first point drops the polygon and records no step; redo is left alone", () => {
    const { doodl, canvas } = make();
    doodl.addShape(rect("a"));
    doodl.addShape(rect("b", 300));
    doodl.undo(); // b can be redone
    doodl.setTool("polygon");
    tap(canvas, 20, 100);
    expect(doodl.canRedo()).toBe(byEngine(true, false));
    expect(doodl.redo()).toBe(byEngine(true, false));
    if (byEngine(true, false)) return; // the old class redid b; the rest is the facade's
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
    expect(doodl.canUndo()).toBe(byEngine(false, true));
    expect(log.events).toEqual(byEngine([], [{ name: "historyChange", canUndo: true, canRedo: false }]));
    tap(canvas, 120, 20);
    expect(doodl.undo()).toBe(byEngine(false, true));
    expect(doodl.canUndo()).toBe(byEngine(false, true));
    expect(doodl.undo()).toBe(byEngine(false, true));
    // the first point taken back: the polygon is gone, nothing to undo, and historyChange says so
    expect(doodl.canUndo()).toBe(false);
    expect(log.events).toEqual(
      byEngine(
        [],
        [
          { name: "historyChange", canUndo: true, canRedo: false },
          { name: "historyChange", canUndo: false, canRedo: false },
        ]
      )
    );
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
    expect(doodl.canUndo()).toBe(byEngine(false, true));
    tap(canvas, 120, 20);
    // a later click
    hover(canvas, 120, 90);
    down(canvas, 120, 90);
    expect(doodl.canUndo()).toBe(false);
    expect(doodl.canRedo()).toBe(false);
    expect(doodl.undo()).toBe(false);
    up(120, 90);
    expect(doodl.canUndo()).toBe(byEngine(false, true));
    expect(doodl.undo()).toBe(byEngine(false, true));
  });

  test("a polygon opens: canUndo and one historyChange; it closes: its step, one more", () => {
    const { doodl, canvas, log } = make({ initialTool: "polygon" });
    tap(canvas, 20, 20);
    expect(doodl.canUndo()).toBe(byEngine(false, true));
    expect(log.names().filter((n) => n === "historyChange")).toHaveLength(byEngine(0, 1));
    tap(canvas, 120, 20);
    tap(canvas, 120, 90);
    dblclick(canvas, 120, 90);
    expect(doodl.getShapes()).toHaveLength(1);
    expect(doodl.canUndo()).toBe(true);
    expect(log.names().filter((n) => n === "historyChange")).toHaveLength(byEngine(1, 2));
  });
});

describe("the snapshot rule", () => {
  // TODAY. Retires at stage 6 (the swap puts patches under the facade; the document already does this, see
  // `document/__tests__/history.test.ts`). Ruled: the test after it.
  legacyOnly("TODAY (retires at stage 6): undo and redo clear the selection", () => {
    const { doodl, log } = make();
    addTwoRects(doodl);
    doodl.updateShapes([{ id: "a", updates: { x: 60 } as never }]);
    doodl.select(["a", "b"]);
    log.clear();
    doodl.undo();
    expect(doodl.getSelectedIds()).toEqual([]);
    expect(log.events.filter((e) => e.name === "selectionChange")).toEqual([{ name: "selectionChange", ids: [] }]);
    doodl.select(["b"]);
    doodl.redo();
    expect(doodl.getSelectedIds()).toEqual([]);
  });

  // RULED (flips at stage 6, section 8.1 "Undo", 13.1 Q6): undo restores the selection from before the step, redo
  // the selection after it. Fails today on the first selection assertion (an undo clears it).
  flipsAt6("RULED (flips at stage 6): undo restores the selection from before the step, redo the one after it; selectionChange only when it changed", () => {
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

  // TODAY. Retires at stage 6: the next four tests encode the snapshot rule.
  legacyOnly("TODAY (retires at stage 6): undo puts the snapshot back and overwrites a host's setShapes; redo brings the host's shapes back", () => {
    const { doodl } = make();
    addTwoRects(doodl);
    doodl.updateShapes([{ id: "a", updates: { x: 60 } as never }]); // step
    // the host changes the drawing outside the history
    doodl.setShapes([...doodl.getAllShapes(), rect("host", 300)]);
    expect(ids(doodl)).toEqual(["a", "b", "host"]);
    expect(doodl.canUndo()).toBe(true);

    doodl.undo();
    // the snapshot from before the step: a at 50, b, and no "host"
    expect(ids(doodl)).toEqual(["a", "b"]);
    expect(shape(doodl, "a").x).toBe(50);

    doodl.redo();
    // redo restores what was there when the undo ran: the step's result and the host's shape
    expect(ids(doodl)).toEqual(["a", "b", "host"]);
    expect(shape(doodl, "a").x).toBe(60);
  });

  legacyOnly("TODAY (retires at stage 6): an importJSON after a step is lost by the undo of that step", () => {
    const { doodl } = make();
    doodl.addShape(rect("a"));
    doodl.importJSON(JSON.stringify({ shapes: [rect("loaded", 200)] }));
    expect(ids(doodl)).toEqual(["loaded"]);
    doodl.undo();
    expect(ids(doodl)).toEqual([]); // the loaded drawing is gone, not just the step
    doodl.redo();
    expect(ids(doodl)).toEqual(["loaded"]);
  });

  legacyOnly("TODAY (retires at stage 6): a host edit of a shape's fields made after a step is reverted by an undo of the step", () => {
    const { doodl } = make();
    addTwoRects(doodl);
    doodl.updateShapes([{ id: "b", updates: { x: 120 } as never }]); // step
    doodl.setShapes(doodl.getAllShapes().map((s) => (s.id === "a" ? ({ ...s, x: 90 } as never) : s))); // host edit, no step
    expect(shape(doodl, "a").x).toBe(90);
    doodl.undo();
    expect(shape(doodl, "a").x).toBe(50);
    expect(shape(doodl, "b").x).toBe(200);
  });

  // RULED (flips at stage 6; section 8.1 "Undo: host edits made outside history stay", 13.1 Q6): undo reverts
  // only the patches of its own step. These three fail today on the first id/x assertion after the undo.
  flipsAt6("RULED (flips at stage 6): undo reverts only its own step: a host's setShapes made since stays; redo puts the step back and keeps it", () => {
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

  flipsAt6("RULED (flips at stage 6): an importJSON after a step stays when that step is undone", () => {
    const { doodl } = make();
    doodl.addShape(rect("a"));
    doodl.importJSON(JSON.stringify({ shapes: [rect("loaded", 200)] }));
    expect(ids(doodl)).toEqual(["loaded"]);
    doodl.undo(); // the step's own patch (the add of "a") has nothing left to remove
    expect(ids(doodl)).toEqual(["loaded"]);
  });

  flipsAt6("RULED (flips at stage 6): a host edit of another shape's fields after a step survives the undo of the step", () => {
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

  // RULED (flips at stage 6; section 14 item 6): an untracked add records no step, and undo never rebuilds the
  // list, so the z-order is kept. Fails today: the add of the backdrop shape is a step of its own.
  flipsAt6("RULED (flips at stage 6): adding an untracked shape makes no step, and undo keeps the order of the shapes", () => {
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

  // RULED (flips at stage 6; section 15 item 4): for tracked marks a redone add and an undone removal go back to the
  // index their patch recorded, clamped to the length of the list. Fails today (an undo restores the old snapshot and
  // drops the host's shape).
  flipsAt6("RULED (flips at stage 6): a redone add and an undone removal go back to the index their patch recorded, clamped to the list's length", () => {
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

  // TODAY. Retires at stage 6.
  legacyOnly("TODAY (retires at stage 6): shapes that are not tracked (backdrop) are kept through undo and redo, with an empty step and a changed order", () => {
    const { doodl } = make();
    doodl.addShape(rect("a"));
    doodl.addShape({ id: "found", type: "rect", x: 200, y: 200, width: 10, height: 10, style: {}, behavior: "backdrop" } as never);
    // addShape pushes a step for a backdrop shape too (unlike updateShapes): the first undo changes no shape, but
    // it rebuilds the list with the untracked shapes FIRST, so the order (the z-order) is not the one before
    expect(doodl.undo()).toBe(true);
    expect(ids(doodl)).toEqual(["found", "a"]);
    expect(doodl.undo()).toBe(true);
    expect(doodl.canUndo()).toBe(false);
    expect(ids(doodl)).toEqual(["found"]);
    doodl.redo();
    expect(ids(doodl)).toEqual(["found", "a"]);
  });

  test("the history is of tracked shapes only: a drawing's undo does not remove a backdrop shape added since", () => {
    const { doodl } = make();
    doodl.addShape(rect("a"));
    doodl.setShapesByBehavior("backdrop", [{ id: "hit", type: "rect", x: 1, y: 1, width: 5, height: 5, style: {} } as never]);
    doodl.undo();
    expect(ids(doodl)).toEqual(["hit"]);
  });
});
