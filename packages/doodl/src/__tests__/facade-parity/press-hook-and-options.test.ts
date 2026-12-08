// @vitest-environment jsdom
/**
 * Facade parity, part 9 (engine stage 6a): the options stage 6 adds.
 *
 * - `onBeforePress(event, point)`, on both engines: called at every primary press before the instance reads
 *   it, so what it changes is what this very press sees (doodl-notes' press hook, replacing its dependence on
 *   the order of its own capture listener and the core's; `notes-listener-order.test.ts` stays as a guard).
 * - `history: false`, on the facade only (the old class never had it).
 * - A touch the browser cancels during an open polygon (RULED.md, stage 6, point 2): the facade keeps the
 *   polygon without that touch's vertex; the old class drops the polygon.
 */

import { describe, expect, test, vi } from "vitest";
import type { Point } from "../../types";
import { pointerEvent } from "../page-view-harness";
import { addTwoRects, byEngine, down, drag, make, NEXT, press, shape, up, useRig } from "./harness";

useRig();

describe("onBeforePress", () => {
  test("it is called at a press, before the press is read, with the point in shape units", () => {
    const calls: Array<{ type: string; point: Point; shapes: number }> = [];
    const { doodl, canvas } = make({
      scale: 2,
      onBeforePress: (event, point) => calls.push({ type: event.type, point, shapes: doodl.getAllShapes().length }),
    });
    down(canvas, 100, 60);
    expect(calls).toEqual([{ type: "mousedown", point: { x: 50, y: 30 }, shapes: 0 }]);
    up(100, 60);
    expect(calls).toHaveLength(1);
  });

  test("a tool set in the hook is the tool of this very press: it draws", () => {
    const { doodl, canvas } = make({ onBeforePress: () => doodl.setTool("rect") });
    drag(canvas, [20, 20], [120, 90]);
    expect(doodl.getShapes()).toHaveLength(1);
    expect(doodl.getShapes()[0]).toMatchObject({ type: "rect", x: 20, y: 20, width: 100, height: 70 });
  });

  test("a mark selected in the hook is dragged by this very press", () => {
    const { doodl, canvas } = make({ onBeforePress: () => doodl.select(["a"]) });
    addTwoRects(doodl);
    drag(canvas, [100, 90], [130, 120]);
    expect(shape(doodl, "a")).toMatchObject({ x: 80, y: 80 });
  });

  test("preventDefault in the hook does not stop the press", () => {
    const { doodl, canvas } = make({
      initialTool: "rect",
      onBeforePress: (event) => event.preventDefault(),
    });
    drag(canvas, [20, 20], [120, 90]);
    expect(doodl.getShapes()).toHaveLength(1);
  });

  // The hook is a guard (it switches the tool or the selection): a broken one must not let the press draw with
  // the wrong tool. What it throws is reported (reportError), that press is dropped, the next one works.
  test("a throw in the hook is reported and drops that press: nothing is drawn; the next press draws", () => {
    const reported = vi.fn();
    vi.stubGlobal("reportError", reported);
    const boom = new Error("host hook");
    let fail = true;
    const { doodl, canvas, log } = make({
      initialTool: "rect",
      onBeforePress: () => {
        if (fail) throw boom;
      },
    });
    expect(() => drag(canvas, [20, 20], [120, 90])).not.toThrow();
    expect(reported).toHaveBeenCalledWith(boom);
    expect(doodl.getShapes()).toEqual([]);
    expect(log.events).toEqual([]);
    fail = false;
    drag(canvas, [20, 20], [120, 90]);
    expect(doodl.getShapes()).toHaveLength(1);
  });

  test("a throw in the hook at a touch is reported and drops that touch; the next touch draws", () => {
    const reported = vi.fn();
    vi.stubGlobal("reportError", reported);
    let fail = true;
    const { doodl, canvas } = make({
      initialTool: "rect",
      onBeforePress: () => {
        if (fail) throw new Error("host hook");
      },
    });
    const stroke = (): void => {
      canvas.dispatchEvent(pointerEvent("pointerdown", 20, 20));
      window.dispatchEvent(pointerEvent("pointermove", 60, 50));
      window.dispatchEvent(pointerEvent("pointerup", 120, 90));
    };
    stroke();
    expect(reported).toHaveBeenCalledTimes(1);
    expect(doodl.getShapes()).toEqual([]);
    fail = false;
    stroke();
    expect(doodl.getShapes()).toHaveLength(1);
  });

  test("a touch that may scroll the page (Select, empty space) reaches the hook only at its tap", () => {
    const types: string[] = [];
    const { canvas } = make({ onBeforePress: (event) => types.push(event.type) });
    // a scroll: never the view's, never the hook's
    canvas.dispatchEvent(pointerEvent("pointerdown", 300, 200));
    window.dispatchEvent(pointerEvent("pointermove", 300, 260));
    window.dispatchEvent(pointerEvent("pointerup", 300, 280));
    expect(types).toEqual([]);
    // a tap: the view takes it at its lift, and the hook hears it then
    canvas.dispatchEvent(pointerEvent("pointerdown", 300, 200));
    expect(types).toEqual([]);
    window.dispatchEvent(pointerEvent("pointerup", 300, 200));
    expect(types).toEqual(["pointerup"]);
  });

  test("a hook that switches to Select over empty space hands the touch to the page: it draws nothing", () => {
    const types: string[] = [];
    const { doodl, canvas } = make({
      initialTool: "rect",
      onBeforePress: (event) => {
        types.push(event.type);
        doodl.setTool("select");
      },
    });
    canvas.dispatchEvent(pointerEvent("pointerdown", 20, 20));
    window.dispatchEvent(pointerEvent("pointermove", 60, 50));
    window.dispatchEvent(pointerEvent("pointerup", 120, 90));
    expect(doodl.getShapes()).toEqual([]);
    expect(types).toEqual(["pointerdown"]);
  });

  test("destroying the instance in the hook ends the press: nothing is drawn, nothing throws", () => {
    const { doodl, canvas, log } = make({ initialTool: "rect", onBeforePress: () => doodl.destroy() });
    expect(() => drag(canvas, [20, 20], [120, 90])).not.toThrow();
    expect(log.events).toEqual([]);
  });

  test("a right-button press is not a press: the hook is not called", () => {
    const hook = vi.fn();
    const { canvas } = make({ onBeforePress: hook });
    down(canvas, 20, 20, { button: 2 });
    up(20, 20, { button: 2 });
    expect(hook).not.toHaveBeenCalled();
  });

  test("a touch is a press too (touch on): the hook gets the pointer event", () => {
    const types: string[] = [];
    const { doodl, canvas } = make({ onBeforePress: (event) => types.push(event.type) });
    doodl.setTool("rect");
    canvas.dispatchEvent(pointerEvent("pointerdown", 20, 20));
    window.dispatchEvent(pointerEvent("pointermove", 60, 50));
    window.dispatchEvent(pointerEvent("pointerup", 120, 90));
    expect(types).toEqual(["pointerdown"]);
    expect(doodl.getShapes()).toHaveLength(1);
  });

  test("with touch off, a touch reaches the hook only as the mouse press the browser sends", () => {
    const types: string[] = [];
    const { canvas } = make({ touch: false, onBeforePress: (event) => types.push(event.type) });
    canvas.dispatchEvent(pointerEvent("pointerdown", 20, 20));
    expect(types).toEqual([]);
  });
});

describe.skipIf(!NEXT)("history: false (the facade)", () => {
  const off = { history: false } as never;

  test("nothing is recorded: undo and redo do nothing, historyChange never fires", () => {
    const { doodl, canvas, log } = make({ ...(off as object), initialTool: "rect" });
    drag(canvas, [20, 20], [120, 90]);
    doodl.addShape({ id: "x", type: "rect", x: 200, y: 20, width: 20, height: 20, style: {} } as never);
    expect(doodl.getShapes()).toHaveLength(2);
    expect(doodl.canUndo()).toBe(false);
    expect(doodl.undo()).toBe(false);
    expect(doodl.redo()).toBe(false);
    doodl.clearHistory();
    expect(log.count("historyChange")).toBe(0);
    expect(doodl.getShapes()).toHaveLength(2);
  });

  test("the undo keys are left to the page: not prevented, nothing changes", () => {
    const { doodl } = make(off);
    addTwoRects(doodl);
    expect(press(document.body, "z", { ctrlKey: true })).toBe(false);
    expect(press(document.body, "z", { ctrlKey: true, shiftKey: true })).toBe(false);
    expect(press(document.body, "y", { ctrlKey: true })).toBe(false);
    expect(doodl.getShapes()).toHaveLength(2);
  });

  test("Delete still deletes, with no step", () => {
    const { doodl } = make(off);
    addTwoRects(doodl);
    doodl.select(["a"]);
    expect(press(document.body, "Delete")).toBe(true);
    expect(doodl.getShapes().map((s) => s.id)).toEqual(["b"]);
    expect(doodl.canUndo()).toBe(false);
  });
});

describe("a touch the browser cancels during an open polygon", () => {
  test("the facade keeps the polygon without that touch's vertex; the old class drops it", () => {
    const { doodl, canvas } = make({ initialTool: "polygon" });
    const tap = (x: number, y: number): void => {
      canvas.dispatchEvent(pointerEvent("pointerdown", x, y));
      window.dispatchEvent(pointerEvent("pointerup", x, y));
    };
    tap(20, 20);
    tap(120, 20);
    // the third touch begins, then the browser takes it for a scroll
    canvas.dispatchEvent(pointerEvent("pointerdown", 200, 150));
    window.dispatchEvent(pointerEvent("pointercancel", 200, 150));
    expect(doodl.getShapes()).toEqual([]);
    // the next tap is the third vertex on the facade, and it stays open: a touch polygon closes on a tap near
    // its first vertex, not on its third tap; on the old class it starts a new polygon
    tap(120, 90);
    expect(doodl.getShapes()).toEqual([]);
    // a fourth vertex, then a tap on the first closes it (facade). TODAY the old class has the stale-cursor
    // bug: its new polygon (120,90), (20,90) closes on its third tap wherever it lands, because a touch never
    // moves its cursor off the first click (its controller has 15 B of budget; it goes with the class at 6b)
    tap(20, 90);
    tap(22, 22);
    expect(doodl.getShapes().map((s) => (s as unknown as { points: Point[] }).points)).toEqual(
      byEngine(
        [[{ x: 120, y: 90 }, { x: 20, y: 90 }, { x: 22, y: 22 }]],
        [[{ x: 20, y: 20 }, { x: 120, y: 20 }, { x: 120, y: 90 }, { x: 20, y: 90 }]]
      )
    );
  });
});
