// @vitest-environment jsdom
/**
 * Facade parity, part 6: the events: which fire for what, in which order, and
 * when (synchronously, and what the instance already says when one fires).
 *
 * The table pins today's event sequence of every operation. The ruling
 * (n-uf/doodl#95, section 8.1) keeps `shapesChange` firing on every drag move
 * in the facade ("the facade keeps today's behaviour"), so the drag rows must
 * stay as they are through the swap. Two rows are surprising and pinned as
 * they are: `stateChange` never fires for a move or a resize (a host that
 * saves on `stateChange` misses them), and `historyChange` fires BEFORE the
 * shapes of an undo are restored.
 *
 * Reused (see README.md): `doodl-transform-undo.test.ts` counts `shapesChange`
 * per move for a drag; `doodl-update-shapes.test.ts` pins `updateShapes`'s
 * events; `state-format.test.ts` pins the events of a load.
 */

import { describe, expect, test } from "vitest";
import { addTwoRects, down, drag, make, move, press, up, useRig } from "./harness";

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
  const rows: Array<[string, (r: ReturnType<typeof make>) => void, string[]]> = [
    ["addShape", (r) => r.doodl.addShape(rect("c")), [HISTORY, SHAPES, STATE]],
    ["removeShape", (r) => r.doodl.removeShape("a"), [HISTORY, SHAPES, SELECTION, STATE]],
    ["deleteSelected", (r) => r.doodl.deleteSelected(), [HISTORY, SHAPES, SELECTION, STATE]],
    ["clearAll", (r) => r.doodl.clearAll(), [HISTORY, SHAPES, SELECTION, STATE]],
    ["updateShapes that changes a shape", (r) => r.doodl.updateShapes([{ id: "a", updates: { x: 60 } as never }]), [HISTORY, SHAPES, STATE]],
    ["updateShapes that changes nothing", (r) => r.doodl.updateShapes([{ id: "a", updates: { x: 50 } as never }]), []],
    ["setShapes", (r) => r.doodl.setShapes([rect("x")]), [SHAPES, SELECTION, STATE]],
    ["setState", (r) => r.doodl.setState({ version: 1, shapes: [rect("x")] }), [SHAPES, SELECTION, STATE]],
    ["importJSON", (r) => r.doodl.importJSON(JSON.stringify({ shapes: [rect("x")] })), [SHAPES, SELECTION, STATE]],
    ["setShapesByBehavior", (r) => r.doodl.setShapesByBehavior("backdrop", [rect("x")]), [SHAPES, STATE]],
    ["clearShapesByBehavior", (r) => r.doodl.clearShapesByBehavior("backdrop"), [SHAPES, STATE]],
    ["select", (r) => r.doodl.select(["b"]), [SELECTION]],
    ["selectAll", (r) => r.doodl.selectAll(), [SELECTION]],
    ["deselectAll", (r) => r.doodl.deselectAll(), [SELECTION]],
    ["clearHistory", (r) => r.doodl.clearHistory(), [HISTORY]],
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

  test("undo and redo: historyChange, shapesChange, selectionChange, stateChange", () => {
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
    expect(log.names()).toEqual([SHAPES, SHAPES, SHAPES, SHAPES, HISTORY]);
    expect(log.events.at(-1)).toEqual({ name: HISTORY, canUndo: true, canRedo: false });
  });

  test("SURPRISE: stateChange never fires for a move or a resize: a host that saves on stateChange does not see them", () => {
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

  test("in shapesChange, selectionChange and stateChange the instance already holds the new state", () => {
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

  test("SURPRISE: historyChange of an undo fires before the shapes are put back: a handler reading getShapes sees the shapes as they were", () => {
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

  test("a listener that throws stops the call: the error reaches the caller, later listeners and later events of the call do not run, the change is already made", () => {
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
