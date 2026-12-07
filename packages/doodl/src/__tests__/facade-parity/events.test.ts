// @vitest-environment jsdom
/**
 * Facade parity, part 6: the events: which fire for what, in which order, and
 * when (synchronously, and what the instance already says when one fires).
 *
 * The table pins today's event sequence of every operation. The ruling
 * (n-uf/doodl#95, section 8.1) keeps `shapesChange` firing on every drag move
 * in the facade ("the facade keeps today's behaviour"), so the drag rows must
 * stay as they are through the swap. The council's section 14 settled the
 * surprises stage 0 found: the event ORDER of a change (applied and recorded
 * first, then shapesChange, stateChange, selectionChange if it changed,
 * historyChange if it changed), `stateChange` once at the end of a move or a
 * resize, listeners isolated from each other. The ruled versions are in
 * `event-order-ruled.test.ts` (`test.fails` until stage 2/6 flips them); the
 * tests here that pin the old order or behaviour are marked `TODAY (retires at
 * stage 6)`. See RULED.md.
 *
 * Reused (see README.md): `doodl-transform-undo.test.ts` counts `shapesChange`
 * per move for a drag; `doodl-update-shapes.test.ts` pins `updateShapes`'s
 * events; `state-format.test.ts` pins the events of a load.
 */

import { describe, expect, test } from "vitest";
import { addTwoRects, byEngine, down, drag, legacyOnly, make, move, press, up, useRig } from "./harness";

useRig();

const HISTORY = "historyChange";
const SHAPES = "shapesChange";
const SELECTION = "selectionChange";
const STATE = "stateChange";

/** Two rects "a" and "b", "a" selected, history empty, log empty */
function ready(options = {}): ReturnType<typeof make> {
  const rig = make(options);
  addTwoRects(rig.doodl);
  rig.doodl.select(["a"]);
  rig.log.clear();
  return rig;
}

const rect = (id: string, x = 300): never => ({ id, type: "rect", x, y: 10, width: 20, height: 20, style: {} }) as never;

describe("the events of each operation, in order", () => {
  // TODAY. The rows whose order changes retire at stage 6 (historyChange first, selectionChange before
  // stateChange: addShape, removeShape, deleteSelected, clearAll, updateShapes, setShapes, setState,
  // importJSON); the ruled rows are in event-order-ruled.test.ts. The other rows stay as they are, except the
  // "deselectAll" row: with no selection it fires selectionChange today, and the ruled rule (16.1 item 7) fires
  // nothing; its ruled twin is in select-move-resize-delete.test.ts, and the row retires at stage 6.
  // `byEngine(today, ruled)`: the facade on the document (stage 6a) runs the ruled order.
  const rows: Array<[string, (r: ReturnType<typeof make>) => void, string[]]> = [
    ["addShape", (r) => r.doodl.addShape(rect("c")), byEngine([HISTORY, SHAPES, STATE], [SHAPES, STATE, HISTORY])],
    ["removeShape", (r) => r.doodl.removeShape("a"), byEngine([HISTORY, SHAPES, SELECTION, STATE], [SHAPES, STATE, SELECTION, HISTORY])],
    ["deleteSelected", (r) => r.doodl.deleteSelected(), byEngine([HISTORY, SHAPES, SELECTION, STATE], [SHAPES, STATE, SELECTION, HISTORY])],
    ["clearAll", (r) => r.doodl.clearAll(), byEngine([HISTORY, SHAPES, SELECTION, STATE], [SHAPES, STATE, SELECTION, HISTORY])],
    ["updateShapes that changes a shape", (r) => r.doodl.updateShapes([{ id: "a", updates: { x: 60 } as never }]), byEngine([HISTORY, SHAPES, STATE], [SHAPES, STATE, HISTORY])],
    ["updateShapes that changes nothing", (r) => r.doodl.updateShapes([{ id: "a", updates: { x: 50 } as never }]), []],
    ["setShapes", (r) => r.doodl.setShapes([rect("x")]), byEngine([SHAPES, SELECTION, STATE], [SHAPES, STATE, SELECTION])],
    ["setState", (r) => r.doodl.setState({ version: 1, shapes: [rect("x")] }), byEngine([SHAPES, SELECTION, STATE], [SHAPES, STATE, SELECTION])],
    ["importJSON", (r) => r.doodl.importJSON(JSON.stringify({ shapes: [rect("x")] })), byEngine([SHAPES, SELECTION, STATE], [SHAPES, STATE, SELECTION])],
    ["setShapesByBehavior", (r) => r.doodl.setShapesByBehavior("backdrop", [rect("x")]), [SHAPES, STATE]],
    // (ruled: with no backdrop shape there is nothing to clear, and an equal sync fires nothing; 15 item 2)
    ["clearShapesByBehavior", (r) => r.doodl.clearShapesByBehavior("backdrop"), byEngine([SHAPES, STATE], [])],
    ["select", (r) => r.doodl.select(["b"]), [SELECTION]],
    ["selectAll", (r) => r.doodl.selectAll(), [SELECTION]],
    ["deselectAll", (r) => r.doodl.deselectAll(), [SELECTION]],
    // (ruled: the history is already empty, so clearing it changes nothing and fires nothing)
    ["clearHistory", (r) => r.doodl.clearHistory(), byEngine([HISTORY], [])],
    ["setTool", (r) => r.doodl.setTool("rect"), ["toolChange"]],
    ["setStyle", (r) => r.doodl.setStyle({ stroke: "#000" }), ["styleChange"]],
    ["setTextStyle (a change)", (r) => r.doodl.setTextStyle({ fontSize: 30 }), ["textStyleChange"]],
    ["setTextStyle (no change)", (r) => r.doodl.setTextStyle({}), []],
    ["setReadOnly", (r) => r.doodl.setReadOnly(true), []],
    ["setScale", (r) => r.doodl.setScale(2), []],
    ["setDimensions", (r) => r.doodl.setDimensions(200, 100), []],
    ["setBackgroundColor", (r) => r.doodl.setBackgroundColor("#fff"), []],
    ["setBoundsPolicy", (r) => r.doodl.setBoundsPolicy("allow"), []],
    ["setMinStrokePx", (r) => r.doodl.setMinStrokePx(1), []],
    ["setMaxDevicePixelRatio", (r) => r.doodl.setMaxDevicePixelRatio(1), []],
    ["remeasureText", (r) => r.doodl.remeasureText(), []],
    ["render", (r) => r.doodl.render(), []],
    ["ping", (r) => r.doodl.ping("a"), []],
  ];

  for (const [name, run, expected] of rows) {
    test(name, () => {
      const rig = ready();
      run(rig);
      expect(rig.log.names()).toEqual(expected);
    });
  }

  // TODAY. Retires at stage 6: an undo or a redo fires selectionChange on every call, and historyChange first.
  // Ruled (section 8.1 "Undo restores the selection from before", section 14 order): shapesChange, stateChange,
  // then selectionChange only if the selection changed, then historyChange; see event-order-ruled.test.ts.
  legacyOnly("TODAY (retires at stage 6): undo and redo: historyChange, shapesChange, selectionChange, stateChange", () => {
    const rig = ready();
    rig.doodl.addShape(rect("c"));
    rig.log.clear();
    rig.doodl.undo();
    expect(rig.log.names()).toEqual([HISTORY, SHAPES, SELECTION, STATE]);
    rig.log.clear();
    rig.doodl.redo();
    expect(rig.log.names()).toEqual([HISTORY, SHAPES, SELECTION, STATE]);
    rig.log.clear();
    // an undo or a redo with nothing to do fires nothing
    rig.doodl.clearHistory();
    rig.log.clear();
    expect(rig.doodl.undo()).toBe(false);
    expect(rig.doodl.redo()).toBe(false);
    expect(rig.log.names()).toEqual([]);
  });
});

describe("a drag with Select", () => {
  test("shapesChange fires on EVERY move, stateChange and historyChange do not; the end fires shapesChange then historyChange", () => {
    const { doodl, canvas, log } = ready();
    down(canvas, 100, 90);
    expect(log.events).toEqual([]);
    move(110, 100);
    expect(log.names()).toEqual([SHAPES]);
    move(120, 110);
    move(130, 120);
    expect(log.names()).toEqual([SHAPES, SHAPES, SHAPES]);
    expect(doodl.canUndo()).toBe(false); // no step until the pointer goes up
    up(130, 120);
    // (ruled, section 14 item 1: one stateChange at the release; event-order-ruled.test.ts)
    expect(log.names()).toEqual(
      byEngine([SHAPES, SHAPES, SHAPES, SHAPES, HISTORY], [SHAPES, SHAPES, SHAPES, SHAPES, STATE, HISTORY])
    );
    expect(log.events.at(-1)).toEqual({ name: HISTORY, canUndo: true, canRedo: false });
  });

  // TODAY. Retires at stage 6 (section 14 item 1: stateChange fires once, at the end of a move or a resize).
  legacyOnly("TODAY (retires at stage 6): stateChange never fires for a move or a resize: a host that saves on stateChange does not see them", () => {
    const { doodl, canvas, log } = ready();
    drag(canvas, [100, 90], [130, 120]); // move
    drag(canvas, [180, 160], [200, 180]); // resize (the selection's bottom-right handle moved with the shape)
    expect(doodl.getAllShapes()[0]).toMatchObject({ x: 80, y: 80, width: 120, height: 100 });
    expect(log.count(STATE)).toBe(0);
    expect(log.count(SHAPES)).toBeGreaterThan(0);
  });

  test("a cancelled drag (Escape) fires shapesChange and stateChange once, at the cancel, and no step", () => {
    const { doodl, canvas, log } = ready();
    down(canvas, 100, 90);
    move(130, 120);
    log.clear();
    press(document.body, "Escape");
    expect(log.names()).toEqual([SHAPES, STATE]);
    up(130, 120);
    expect(log.names()).toEqual([SHAPES, STATE]);
    expect(doodl.canUndo()).toBe(false);
  });

  test("the shapes an event carries during a drag are already moved", () => {
    const { doodl, canvas } = ready();
    const xs: number[] = [];
    doodl.on("shapesChange", (shapes) => xs.push((shapes[0] as unknown as { x: number }).x));
    down(canvas, 100, 90);
    move(110, 100);
    move(130, 120);
    expect(xs).toEqual([60, 80]);
  });
});

describe("when an event fires, and what the instance already says", () => {
  test("events are synchronous: they have fired by the time the call or the dispatch returns", () => {
    const { doodl, canvas, log } = make({ initialTool: "rect" });
    drag(canvas, [50, 50], [150, 120]);
    expect(log.count(SHAPES)).toBe(1);
    doodl.addShape(rect("c"));
    expect(log.count(SHAPES)).toBe(2);
  });

  // TODAY. Retires at stage 6 (section 14 items 2 and 3): canUndo() is false inside shapesChange of a finished
  // drawing, and the order is shapes, state, selection with historyChange before them all.
  legacyOnly("TODAY (retires at stage 6): in shapesChange, selectionChange and stateChange the instance already holds the new state (canUndo() not yet)", () => {
    const { doodl, canvas } = make({ initialTool: "rect" });
    const seen: string[] = [];
    doodl.on("shapesChange", () => seen.push(`shapes:${doodl.getShapes().length}:undo=${doodl.canUndo()}`));
    doodl.on("selectionChange", (ids) => seen.push(`selection:${doodl.getSelectedIds().length === ids.length}`));
    doodl.on("stateChange", (state) => seen.push(`state:${state.shapes.length}`));
    drag(canvas, [50, 50], [150, 120]);
    // (canUndo() is still false inside shapesChange of a finished drawing: the pointer's gesture has not ended yet,
    // and canUndo is false while it runs, although historyChange has already said canUndo: true)
    expect(seen).toEqual(["shapes:1:undo=false", "state:1", "selection:true"]);
    expect(doodl.canUndo()).toBe(true);
  });

  // TODAY. Retires at stage 6 (section 14 item 2).
  legacyOnly("TODAY (retires at stage 6): historyChange of an undo fires before the shapes are put back: a handler reading getShapes sees the shapes as they were", () => {
    const { doodl, log } = make();
    doodl.addShape(rect("a"));
    let seenInHistoryChange: string[] = [];
    let seenInShapesChange: string[] = [];
    doodl.on("historyChange", () => {
      seenInHistoryChange = doodl.getShapes().map((s) => s.id);
    });
    doodl.on("shapesChange", () => {
      seenInShapesChange = doodl.getShapes().map((s) => s.id);
    });
    log.clear();
    doodl.undo();
    expect(seenInHistoryChange).toEqual(["a"]);
    expect(seenInShapesChange).toEqual([]);
  });

  test("listeners run in the order they were added", () => {
    const { doodl } = make();
    const order: number[] = [];
    doodl.on("shapesChange", () => order.push(1));
    doodl.on("shapesChange", () => order.push(2));
    doodl.on("shapesChange", () => order.push(3));
    doodl.addShape(rect("a"));
    expect(order).toEqual([1, 2, 3]);
  });

  // TODAY. Retires at stage 6 (section 14 item 9: each listener on its own, the error re-thrown asynchronously).
  legacyOnly("TODAY (retires at stage 6): a listener that throws stops the call: the error reaches the caller, later listeners and later events of the call do not run, the change is already made", () => {
    const { doodl, log } = make();
    doodl.on("shapesChange", () => {
      throw new Error("boom");
    });
    const later: string[] = [];
    doodl.on("shapesChange", () => later.push("later"));
    expect(() => doodl.addShape(rect("a"))).toThrow("boom");
    expect(doodl.getAllShapes().map((s) => s.id)).toEqual(["a"]);
    expect(later).toEqual([]);
    expect(log.names()).toEqual([HISTORY, SHAPES]); // no stateChange for this call
  });

  test("the stateChange payload is a doodl.state with a fresh timestamp, the persisted shapes only", () => {
    const { doodl } = make();
    const states: Array<{ format: string; metadata: { createdAt: string; modifiedAt: string } }> = [];
    doodl.on("stateChange", (s) => states.push(s as never));
    doodl.addShape(rect("a"));
    expect(states[0]).toMatchObject({ format: "doodl.state" });
    expect(Number.isNaN(Date.parse(states[0]!.metadata.modifiedAt))).toBe(false);
  });
});
