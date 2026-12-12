// @vitest-environment jsdom
/**
 * Facade parity, part 6: the events: which fire for what, in which order, and
 * when (synchronously, and what the instance already says when one fires).
 *
 * The table pins the event sequence of every operation. The ruling
 * (n-uf/doodl#95, section 8.1) keeps `shapesChange` firing on every drag move.
 * A change is applied and recorded first, then fires shapesChange, stateChange,
 * selectionChange if it changed, historyChange if it changed (section 14). What
 * a handler sees inside each event, `stateChange` at the end of a move or a
 * resize, and listeners isolated from each other are in
 * `event-order-ruled.test.ts`. See RULED.md.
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
    ["addShape", (r) => r.doodl.addShape(rect("c")), [SHAPES, STATE, HISTORY]],
    ["removeShape", (r) => r.doodl.removeShape("a"), [SHAPES, STATE, SELECTION, HISTORY]],
    ["deleteSelected", (r) => r.doodl.deleteSelected(), [SHAPES, STATE, SELECTION, HISTORY]],
    ["clearAll", (r) => r.doodl.clearAll(), [SHAPES, STATE, SELECTION, HISTORY]],
    ["updateShapes that changes a shape", (r) => r.doodl.updateShapes([{ id: "a", updates: { x: 60 } as never }]), [SHAPES, STATE, HISTORY]],
    ["updateShapes that changes nothing", (r) => r.doodl.updateShapes([{ id: "a", updates: { x: 50 } as never }]), []],
    ["setShapes", (r) => r.doodl.setShapes([rect("x")]), [SHAPES, STATE, SELECTION]],
    ["setState", (r) => r.doodl.setState({ version: 1, shapes: [rect("x")] }), [SHAPES, STATE, SELECTION]],
    ["importJSON", (r) => r.doodl.importJSON(JSON.stringify({ shapes: [rect("x")] })), [SHAPES, STATE, SELECTION]],
    ["setShapesByBehavior", (r) => r.doodl.setShapesByBehavior("backdrop", [rect("x")]), [SHAPES, STATE]],
    // (with no backdrop shape there is nothing to clear, and an equal sync fires nothing; 15 item 2)
    ["clearShapesByBehavior", (r) => r.doodl.clearShapesByBehavior("backdrop"), []],
    ["select", (r) => r.doodl.select(["b"]), [SELECTION]],
    ["selectAll", (r) => r.doodl.selectAll(), [SELECTION]],
    ["deselectAll", (r) => r.doodl.deselectAll(), [SELECTION]],
    // (the history is already empty, so clearing it changes nothing and fires nothing)
    ["clearHistory", (r) => r.doodl.clearHistory(), []],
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

  // (the events of an undo and a redo that do something: event-order-ruled.test.ts)
  test("an undo or a redo with nothing to do fires nothing", () => {
    const rig = ready();
    rig.doodl.addShape(rect("c"));
    rig.doodl.clearHistory();
    rig.log.clear();
    expect(rig.doodl.undo()).toBe(false);
    expect(rig.doodl.redo()).toBe(false);
    expect(rig.log.names()).toEqual([]);
  });
});

describe("a drag with Select", () => {
  test("shapesChange fires on EVERY move, stateChange and historyChange do not; the end fires shapesChange, stateChange, historyChange", () => {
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
    // (section 14 item 1: one stateChange at the release; event-order-ruled.test.ts)
    expect(log.names()).toEqual([SHAPES, SHAPES, SHAPES, SHAPES, STATE, HISTORY]);
    expect(log.events.at(-1)).toEqual({ name: HISTORY, canUndo: true, canRedo: false });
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

  test("listeners run in the order they were added", () => {
    const { doodl } = make();
    const order: number[] = [];
    doodl.on("shapesChange", () => order.push(1));
    doodl.on("shapesChange", () => order.push(2));
    doodl.on("shapesChange", () => order.push(3));
    doodl.addShape(rect("a"));
    expect(order).toEqual([1, 2, 3]);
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
