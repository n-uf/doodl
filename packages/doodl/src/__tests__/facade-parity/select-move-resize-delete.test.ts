// @vitest-environment jsdom
/**
 * Facade parity, part 3: selecting, moving, resizing and deleting.
 *
 * Reused, not repeated here (see README.md): the one-undo-step-per-drag rules,
 * cancel by Escape / `setTool` / `setReadOnly`, a mouseup that never came, and
 * polygon vertex edits are `doodl-transform-undo.test.ts`; a click past the
 * edge is `doodl-select-edge.test.ts`; bounds during a drag are
 * `doodl-bounds.test.ts`; touch is `doodl-touch.test.ts`.
 *
 * Added here: what each kind of shape does when it is moved and resized, the
 * select rules (which press selects, which drags), the `select` / `selectAll`
 * / `deselectAll` calls, and every way to delete.
 *
 * TODAY, retires at stage 6: the `log.names()` lists below that put `historyChange`
 * first, or `selectionChange` before `stateChange`, pin the old event order (ruled in
 * `event-order-ruled.test.ts`, section 14; RULED.md). The step counts and the shapes stay.
 */

import { describe, expect, test } from "vitest";
import { addTwoRects, byEngine, click, down, drag, flipsAt6, legacyOnly, make, move, press, shape, up, useRig } from "./harness";

useRig();

const geometry = (doodl: Parameters<typeof shape>[0], id: string): Record<string, unknown> => {
  const { style: _style, id: _id, type: _type, ...rest } = shape(doodl, id);
  return rest;
};

describe("selecting with the mouse", () => {
  test("a click on a shape selects it (selectionChange only); a click on empty space clears", () => {
    const { doodl, canvas, log } = make();
    addTwoRects(doodl);
    log.clear();
    click(canvas, 100, 90);
    expect(doodl.getSelectedIds()).toEqual(["a"]);
    expect(log.events).toEqual([{ name: "selectionChange", ids: ["a"] }]);
    log.clear();
    click(canvas, 350, 250);
    expect(doodl.getSelectedIds()).toEqual([]);
    expect(log.events).toEqual([{ name: "selectionChange", ids: [] }]);
    // selecting is no undo step
    expect(doodl.canUndo()).toBe(false);
  });

  test("Shift-click adds a shape to the selection", () => {
    const { doodl, canvas } = make();
    addTwoRects(doodl);
    click(canvas, 100, 90);
    down(canvas, 230, 80, { shiftKey: true });
    up(230, 80, { shiftKey: true });
    expect(doodl.getSelectedIds()).toEqual(["a", "b"]);
  });

  test("a press on a shape that is not selected selects it but does not drag it; the next drag does", () => {
    const { doodl, canvas, log } = make();
    addTwoRects(doodl);
    log.clear();
    drag(canvas, [100, 90], [130, 120]);
    expect(doodl.getSelectedIds()).toEqual(["a"]);
    expect(geometry(doodl, "a")).toMatchObject({ x: 50, y: 50 });
    expect(log.names()).toEqual(["selectionChange"]);
    drag(canvas, [100, 90], [130, 120]);
    expect(geometry(doodl, "a")).toMatchObject({ x: 80, y: 80 });
  });

  test("the topmost shape under the pointer is the one selected", () => {
    const { doodl, canvas } = make();
    const style = doodl.getStyle();
    doodl.addShape({ id: "low", type: "rect", x: 50, y: 50, width: 100, height: 100, style } as never);
    doodl.addShape({ id: "high", type: "rect", x: 80, y: 80, width: 100, height: 100, style } as never);
    click(canvas, 120, 120);
    expect(doodl.getSelectedIds()).toEqual(["high"]);
  });

  test("a hover moves no selection and fires nothing", () => {
    const { doodl, canvas, log } = make();
    addTwoRects(doodl);
    log.clear();
    canvas.dispatchEvent(new MouseEvent("mousemove", { clientX: 100, clientY: 90, bubbles: true }));
    expect(doodl.getSelectedIds()).toEqual([]);
    expect(log.events).toEqual([]);
  });

  test("backdrop shapes (not selectable) are not selected by a click", () => {
    const { doodl, canvas } = make();
    doodl.addShape({ id: "bd", type: "rect", x: 10, y: 10, width: 50, height: 50, style: {}, behavior: "backdrop" } as never);
    click(canvas, 30, 30);
    expect(doodl.getSelectedIds()).toEqual([]);
  });
});

describe("select, selectAll, deselectAll", () => {
  legacyOnly("TODAY (retires at stage 6): each fires selectionChange with the ids, every time (no check that anything changed)", () => {
    const { doodl, log } = make();
    addTwoRects(doodl);
    log.clear();
    doodl.select(["a"]);
    doodl.select(["a"]);
    doodl.selectAll();
    doodl.deselectAll();
    expect(log.events).toEqual([
      { name: "selectionChange", ids: ["a"] },
      { name: "selectionChange", ids: ["a"] },
      { name: "selectionChange", ids: ["a", "b"] },
      { name: "selectionChange", ids: [] },
    ]);
    expect(doodl.canUndo()).toBe(false);
  });

  // Section 16.1 item 7 (council, n-uf/doodl#95), covered by section 15's changelog line: select(), selectAll() and
  // deselectAll() fire selectionChange only when the ordered id list changes, like every other change.
  flipsAt6("RULED (flips at stage 6): select, selectAll and deselectAll fire selectionChange only when the ordered id list changes", () => {
    const { doodl, log } = make();
    addTwoRects(doodl);
    log.clear();
    doodl.deselectAll(); // [] -> []
    doodl.select([]); // [] -> []
    expect(log.events).toEqual([]);
    doodl.select(["a"]);
    doodl.select(["a"]); // same list
    expect(log.events).toEqual([{ name: "selectionChange", ids: ["a"] }]);
    log.clear();
    doodl.select(["b", "a"]); // same ids, other order: a change
    expect(log.events).toEqual([{ name: "selectionChange", ids: ["b", "a"] }]);
    log.clear();
    doodl.selectAll(); // ["b","a"] -> ["a","b"]: ordered list differs
    expect(log.events).toEqual([{ name: "selectionChange", ids: ["a", "b"] }]);
    log.clear();
    doodl.selectAll(); // already all, same order
    expect(log.events).toEqual([]);
    doodl.deselectAll();
    doodl.deselectAll(); // already empty
    expect(log.events).toEqual([{ name: "selectionChange", ids: [] }]);
    expect(doodl.canUndo()).toBe(false);
  });

  // Stage 6a (not in RULED.md's rows; the hub to confirm): the document's selection holds only marks that are
  // there and selectable, so on the facade `select` drops an unknown id and `selectAll` skips a backdrop mark.
  test("select takes any ids: an id that is not on the canvas is kept in the selection (facade: dropped)", () => {
    const { doodl } = make();
    addTwoRects(doodl);
    doodl.select(["nope", "a"]);
    expect(doodl.getSelectedIds()).toEqual(byEngine(["nope", "a"], ["a"]));
  });

  test("selectAll takes every shape on the canvas, including the ones a click cannot select (facade: selectable ones)", () => {
    const { doodl } = make();
    addTwoRects(doodl);
    doodl.addShape({ id: "bd", type: "rect", x: 300, y: 200, width: 20, height: 20, style: {}, behavior: "backdrop" } as never);
    doodl.selectAll();
    expect(doodl.getSelectedIds()).toEqual(byEngine(["a", "b", "bd"], ["a", "b"]));
  });

  test("a readOnly instance still selects, by click and by call", () => {
    const { doodl, canvas } = make({ readOnly: true });
    addTwoRects(doodl);
    click(canvas, 100, 90);
    expect(doodl.getSelectedIds()).toEqual(["a"]);
    doodl.select(["b"]);
    expect(doodl.getSelectedIds()).toEqual(["b"]);
  });
});

describe("moving a selected shape moves its geometry", () => {
  /** One shape of each kind, big enough that a press in the middle is far from every handle */
  function setup(): ReturnType<typeof make> {
    const rig = make();
    const style = rig.doodl.getStyle();
    const { doodl } = rig;
    doodl.addShape({ id: "e", type: "ellipse", cx: 100, cy: 100, rx: 40, ry: 30, style } as never);
    doodl.addShape({
      id: "p",
      type: "polygon",
      points: [
        { x: 200, y: 50 },
        { x: 260, y: 50 },
        { x: 230, y: 100 },
      ],
      style,
    } as never);
    doodl.addShape({
      id: "f",
      type: "freehand",
      points: [
        { x: 20, y: 200 },
        { x: 60, y: 230 },
        { x: 100, y: 200 },
      ],
      closed: false,
      style: { ...style, fill: "none" },
    } as never);
    doodl.addShape({
      id: "t",
      type: "text",
      text: "hello world",
      x: 250,
      y: 200,
      fontSize: 16,
      fontFamily: "sans-serif",
      textAlign: "left",
      textBaseline: "top",
      style: { fill: "#000", stroke: "none", strokeWidth: 0 },
    } as never);
    doodl.addShape({ id: "h", type: "text-highlight", rects: [{ x: 300, y: 10, width: 90, height: 40 }], text: "x", style } as never);
    doodl.addShape({ id: "r", type: "region", rects: [{ x: 300, y: 100, width: 90, height: 40 }], style } as never);
    doodl.clearHistory();
    return rig;
  }

  const cases: Array<[string, [number, number], Record<string, unknown>]> = [
    ["e", [100, 100], { cx: 110, cy: 106, rx: 40, ry: 30 }],
    [
      "p",
      [230, 70],
      {
        points: [
          { x: 210, y: 56 },
          { x: 270, y: 56 },
          { x: 240, y: 106 },
        ],
      },
    ],
    [
      "f",
      [40, 215],
      {
        points: [
          { x: 30, y: 206 },
          { x: 70, y: 236 },
          { x: 110, y: 206 },
        ],
      },
    ],
    ["t", [272, 209], { x: 260, y: 206, text: "hello world" }],
    ["h", [340, 30], { rects: [{ x: 310, y: 16, width: 90, height: 40 }] }],
    ["r", [340, 120], { rects: [{ x: 310, y: 106, width: 90, height: 40 }] }],
  ];

  for (const [id, from, expected] of cases) {
    test(`${id}: a drag of (+10, +6) moves it by that, as one undo step`, () => {
      const { doodl, canvas } = setup();
      doodl.select([id]);
      drag(canvas, from, [from[0] + 10, from[1] + 6]);
      expect(geometry(doodl, id)).toMatchObject(expected);
      expect(doodl.getSelectedIds()).toEqual([id]);
      expect(doodl.undo()).toBe(true);
      expect(doodl.canUndo()).toBe(false);
      expect(geometry(doodl, id)).not.toMatchObject(expected);
    });
  }

  test("a drag moves every selected shape together", () => {
    const { doodl, canvas } = setup();
    doodl.select(["e", "p"]);
    drag(canvas, [100, 100], [110, 106]);
    expect(geometry(doodl, "e")).toMatchObject({ cx: 110, cy: 106 });
    expect(geometry(doodl, "p")).toMatchObject({ points: [{ x: 210, y: 56 }, { x: 270, y: 56 }, { x: 240, y: 106 }] });
  });

  test("a read-only instance moves nothing", () => {
    const { doodl, canvas } = setup();
    doodl.setReadOnly(true);
    doodl.select(["e"]);
    drag(canvas, [100, 100], [110, 106]);
    expect(geometry(doodl, "e")).toMatchObject({ cx: 100, cy: 100 });
    expect(doodl.canUndo()).toBe(false);
  });
});

describe("resizing from a handle", () => {
  test("an ellipse grows from its bottom-right handle: the opposite corner stays", () => {
    const { doodl, canvas } = make();
    doodl.addShape({ id: "e", type: "ellipse", cx: 100, cy: 100, rx: 40, ry: 30, style: doodl.getStyle() } as never);
    doodl.clearHistory();
    doodl.select(["e"]);
    drag(canvas, [140, 130], [160, 150]);
    expect(geometry(doodl, "e")).toMatchObject({ cx: 110, cy: 110, rx: 50, ry: 40 });
    expect(doodl.undo()).toBe(true);
    expect(geometry(doodl, "e")).toMatchObject({ cx: 100, cy: 100, rx: 40, ry: 30 });
  });

  test("a rect resizes from its bottom-right handle (reused: doodl-transform-undo) and a press off every handle moves it", () => {
    const { doodl, canvas } = make();
    addTwoRects(doodl);
    doodl.select(["a"]);
    drag(canvas, [150, 130], [190, 160]);
    expect(geometry(doodl, "a")).toMatchObject({ x: 50, y: 50, width: 140, height: 110 });
  });

  test("the pointer is held to the canvas during a resize (clampInput)", () => {
    const { doodl, canvas } = make();
    addTwoRects(doodl);
    doodl.select(["a"]);
    drag(canvas, [150, 130], [5000, 4000]);
    expect(geometry(doodl, "a")).toMatchObject({ x: 50, y: 50, width: 350, height: 250 });
  });
});

describe("deleting", () => {
  /** The events of a delete that drops a selected shape: today's order, and the ruled one (section 14) */
  const DELETED_TODAY = ["historyChange", "shapesChange", "selectionChange", "stateChange"];
  const DELETED_RULED = ["shapesChange", "stateChange", "selectionChange", "historyChange"];

  test("Delete and Backspace delete the selection: one step, events in order, selection cleared", () => {
    for (const key of ["Delete", "Backspace"]) {
      const { doodl, log } = make();
      addTwoRects(doodl);
      doodl.select(["a"]);
      log.clear();
      expect(press(document.body, key), key).toBe(true);
      expect(doodl.getShapes().map((s) => s.id)).toEqual(["b"]);
      expect(doodl.getSelectedIds()).toEqual([]);
      expect(log.names()).toEqual(byEngine(DELETED_TODAY, DELETED_RULED));
      expect(doodl.undo()).toBe(true);
      expect(doodl.getShapes().map((s) => s.id)).toEqual(["a", "b"]);
      expect(doodl.canUndo()).toBe(false);
    }
  });

  test("with nothing selected the key does nothing and is left to the page", () => {
    const { doodl, log } = make();
    addTwoRects(doodl);
    log.clear();
    expect(press(document.body, "Delete")).toBe(false);
    expect(doodl.getShapes()).toHaveLength(2);
    expect(log.events).toEqual([]);
  });

  test("deleteSelected deletes the selected shapes as one step; with none selected it does nothing", () => {
    const { doodl, log } = make();
    addTwoRects(doodl);
    log.clear();
    doodl.deleteSelected();
    expect(log.events).toEqual([]);
    doodl.select(["a", "b"]);
    doodl.deleteSelected();
    expect(doodl.getShapes()).toEqual([]);
    expect(doodl.undo()).toBe(true);
    expect(doodl.getShapes().map((s) => s.id)).toEqual(["a", "b"]);
  });

  test("removeShape removes one shape and drops it from the selection; an id that is not there still makes a step", () => {
    const { doodl, log } = make();
    addTwoRects(doodl);
    doodl.select(["a", "b"]);
    log.clear();
    doodl.removeShape("a");
    expect(doodl.getShapes().map((s) => s.id)).toEqual(["b"]);
    expect(doodl.getSelectedIds()).toEqual(["b"]);
    expect(log.names()).toEqual(byEngine(DELETED_TODAY, DELETED_RULED));

    // unknown id: nothing changes, but a step is pushed and everything fires (today's behaviour). The facade:
    // a change that changes nothing records nothing and fires nothing (the ruled rule for every change, 15 item 2)
    const steps = (): number => {
      let n = 0;
      while (doodl.undo()) n++;
      return n;
    };
    log.clear();
    doodl.removeShape("nope");
    expect(log.names()).toEqual(byEngine(DELETED_TODAY, []));
    expect(steps()).toBe(byEngine(2, 1));
  });

  test("clearAll empties the canvas as one step and fires the selection too; on an empty canvas it makes no step but still fires", () => {
    const { doodl, log } = make();
    addTwoRects(doodl);
    doodl.select(["a"]);
    log.clear();
    doodl.clearAll();
    expect(doodl.getAllShapes()).toEqual([]);
    expect(doodl.getSelectedIds()).toEqual([]);
    expect(log.names()).toEqual(byEngine(DELETED_TODAY, DELETED_RULED));
    expect(doodl.undo()).toBe(true);
    expect(doodl.getShapes()).toHaveLength(2);
    doodl.clearAll();
    doodl.clearHistory();
    log.clear();
    doodl.clearAll();
    // (facade: an empty canvas has nothing to clear, so nothing fires; 15 item 2)
    expect(log.names()).toEqual(byEngine(["shapesChange", "selectionChange", "stateChange"], []));
    expect(doodl.canUndo()).toBe(false);
  });

  test("a read-only instance deletes nothing by key or by deleteSelected, and leaves the key to the page", () => {
    const { doodl } = make({ readOnly: true });
    addTwoRects(doodl);
    doodl.select(["a"]);
    expect(press(document.body, "Delete")).toBe(false);
    doodl.deleteSelected();
    expect(doodl.getShapes()).toHaveLength(2);
  });

  test("a mouse drag of a shape that a Delete interrupted: see doodl-transform-undo (two steps, in order)", () => {
    // The pointer is down, Delete runs, the pointer goes up: reused test, one assertion here that no shape is left over.
    const { doodl, canvas } = make();
    addTwoRects(doodl);
    doodl.select(["a"]);
    down(canvas, 100, 90);
    move(110, 100);
    press(document.body, "Delete");
    up(110, 100);
    expect(doodl.getShapes().map((s) => s.id)).toEqual(["b"]);
  });
});
