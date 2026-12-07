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

  test("a throw in the hook is reported (reportError) and the press goes on: it draws", () => {
    const reported = vi.fn();
    vi.stubGlobal("reportError", reported);
    const boom = new Error("host hook");
    const { doodl, canvas } = make({
      initialTool: "rect",
      onBeforePress: () => {
        throw boom;
      },
    });
    expect(() => drag(canvas, [20, 20], [120, 90])).not.toThrow();
    expect(reported).toHaveBeenCalledWith(boom);
    expect(doodl.getShapes()).toHaveLength(1);
  });

  test("a throw in the hook at a touch is reported too, and the touch goes on", () => {
    const reported = vi.fn();
    vi.stubGlobal("reportError", reported);
    const { doodl, canvas } = make({
      initialTool: "rect",
      onBeforePress: () => {
        throw new Error("host hook");
      },
    });
    canvas.dispatchEvent(pointerEvent("pointerdown", 20, 20));
    window.dispatchEvent(pointerEvent("pointermove", 60, 50));
    window.dispatchEvent(pointerEvent("pointerup", 120, 90));
    expect(reported).toHaveBeenCalledTimes(1);
    expect(doodl.getShapes()).toHaveLength(1);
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
    // the next tap is the third vertex on the facade (with no hover the touch polygon closes on its third tap,
    // as develop's does); on the old class it starts a new polygon
    tap(120, 90);
    expect(doodl.getShapes().map((s) => (s as unknown as { points: Point[] }).points)).toEqual(
      byEngine([], [[{ x: 20, y: 20 }, { x: 120, y: 20 }, { x: 120, y: 90 }]])
    );
  });
});
