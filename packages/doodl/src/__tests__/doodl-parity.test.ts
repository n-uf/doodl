// @vitest-environment jsdom
/**
 * Parity tests for standalone `Doodl` (one canvas, keys on window): draw,
 * select, move then undo, delete, escape. Written against the engine before
 * the page-view rewrite and kept green through it.
 */

import { afterEach, describe, expect, it } from "vitest";
import type { RectShape } from "../shapes/rect/types";
import { click, drag, key, mountDoodl, pointer, type Mounted } from "./doodl-harness";

let m: Mounted | null = null;

afterEach(() => {
  m?.destroy();
  m = null;
});

function rects(mounted: Mounted): RectShape[] {
  return mounted.doodl.getShapes() as RectShape[];
}

describe("standalone Doodl parity", () => {
  it("draws a rect with the rect tool and selects it", () => {
    m = mountDoodl({ initialTool: "rect" });
    drag(m.canvas, [10, 10], [60, 40]);
    const shapes = rects(m);
    expect(shapes).toHaveLength(1);
    expect(shapes[0]).toMatchObject({ type: "rect", x: 10, y: 10, width: 50, height: 30 });
    expect(m.doodl.getSelectedIds()).toEqual([shapes[0]!.id]);
    expect(m.doodl.canUndo()).toBe(true);
  });

  it("selects by click, toggles with Shift, clears on empty paper", () => {
    m = mountDoodl({ initialTool: "rect" });
    drag(m.canvas, [10, 10], [40, 40]);
    drag(m.canvas, [100, 10], [140, 40]);
    const [a, b] = rects(m);
    m.doodl.setTool("select");

    click(m.canvas, 20, 20);
    expect(m.doodl.getSelectedIds()).toEqual([a!.id]);

    click(m.canvas, 120, 20, { shift: true });
    expect([...m.doodl.getSelectedIds()].sort()).toEqual([a!.id, b!.id].sort());

    click(m.canvas, 180, 90);
    expect(m.doodl.getSelectedIds()).toEqual([]);
  });

  // A5: a move is one undo step (develop's e825886), so one undo puts the rect back.
  it("moves a selected rect, and one undo puts it back", () => {
    m = mountDoodl({ initialTool: "rect" });
    drag(m.canvas, [10, 10], [40, 40]);
    m.doodl.setTool("select");
    click(m.canvas, 20, 20);
    drag(m.canvas, [20, 20], [50, 30]);
    expect(rects(m)[0]).toMatchObject({ x: 40, y: 20 });

    expect(m.doodl.undo()).toBe(true);
    const after = rects(m);
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ x: 10, y: 10 });
  });

  it("deletes the selection with Delete, and undo restores it", () => {
    m = mountDoodl({ initialTool: "rect" });
    drag(m.canvas, [10, 10], [40, 40]);
    expect(rects(m)).toHaveLength(1);
    key(window, "Delete");
    expect(rects(m)).toHaveLength(0);
    expect(m.doodl.getSelectedIds()).toEqual([]);
    key(window, "z", { ctrl: true });
    expect(rects(m)).toHaveLength(1);
  });

  it("Escape during a draw drops it", () => {
    m = mountDoodl({ initialTool: "rect" });
    pointer(m.canvas, "down", 10, 10);
    pointer(m.canvas, "move", 50, 50);
    key(window, "Escape");
    pointer(m.canvas, "move", 60, 60);
    pointer(m.canvas, "up", 60, 60);
    expect(rects(m)).toHaveLength(0);
  });

  it("keys typed in an input are left alone", () => {
    m = mountDoodl({ initialTool: "rect" });
    drag(m.canvas, [10, 10], [40, 40]);
    const input = document.createElement("input");
    document.body.appendChild(input);
    key(input, "Backspace");
    input.remove();
    expect(rects(m)).toHaveLength(1);
  });

  it("host API: addShape, updateShape, removeShape and setShapes", () => {
    m = mountDoodl();
    m.doodl.addShape({
      id: "r1",
      type: "rect",
      x: 5,
      y: 5,
      width: 10,
      height: 10,
      style: { stroke: "#000", strokeWidth: 1 },
    } as RectShape);
    expect(rects(m).map((s) => s.id)).toEqual(["r1"]);
    m.doodl.updateShape("r1", { x: 20 } as Partial<RectShape>);
    expect(rects(m)[0]).toMatchObject({ x: 20 });
    m.doodl.removeShape("r1");
    expect(rects(m)).toHaveLength(0);
    m.doodl.setShapes([
      {
        id: "r2",
        type: "rect",
        x: 1,
        y: 1,
        width: 2,
        height: 2,
        style: { stroke: "#000", strokeWidth: 1 },
      } as RectShape,
    ]);
    expect(rects(m).map((s) => s.id)).toEqual(["r2"]);
    expect(JSON.parse(m.doodl.exportJSON()).shapes[0]).not.toHaveProperty("pageId");
  });
});
