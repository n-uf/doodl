// @vitest-environment jsdom
/**
 * Standalone Doodl on the page-view engine: one shapesChange per gesture,
 * bounds in page units on high-DPI screens, stored text never wiped by an
 * unrendered text layer, and the approved behaviour changes (Escape clears the
 * selection, undo restores the selection, polygons finish on tool change).
 */

import { afterEach, describe, expect, it } from "vitest";
import type { DrawShape } from "../shapes/common/types/shape";
import type { PolygonShape } from "../shapes/polygon/types";
import type { RectShape } from "../shapes/rect/types";
import {
  click,
  drag,
  key,
  mountDoodl,
  pointer,
  setDevicePixelRatio,
  type Mounted,
} from "./doodl-harness";

let m: Mounted | null = null;

afterEach(() => {
  m?.destroy();
  m = null;
  setDevicePixelRatio(1);
});

// A fill makes the interior hittable (a stroke-only rect is hit on its outline).
const STYLE = { stroke: "#000", strokeWidth: 1, fill: "#ff0", fillOpacity: 0.3 };

function rect(id: string, x: number, y: number, w: number, h: number, extra = {}): RectShape {
  return { id, type: "rect", x, y, width: w, height: h, style: STYLE, ...extra } as RectShape;
}

describe("one commit per gesture", () => {
  it("drawing emits one shapesChange and one history step", () => {
    m = mountDoodl({ initialTool: "rect" });
    const changes: DrawShape[][] = [];
    m.doodl.on("shapesChange", (s) => changes.push(s));
    drag(m.canvas, [10, 10], [60, 40], {}, 8);
    expect(changes).toHaveLength(1);
    expect(m.doodl.getDocument().undoCount).toBe(1);
  });

  it("a move emits no shapesChange until pointer-up, then exactly one", () => {
    m = mountDoodl();
    m.doodl.setShapes([rect("a", 10, 10, 30, 30)]);
    m.doodl.select(["a"]);
    const changes: DrawShape[][] = [];
    m.doodl.on("shapesChange", (s) => changes.push(s));
    const previews: number[] = [];
    m.doodl.getDocument().on("gesturePreview", (e) => previews.push(e.shapes.length));

    pointer(m.canvas, "down", 20, 20);
    for (let i = 1; i <= 5; i++) pointer(m.canvas, "move", 20 + i * 5, 20);
    expect(changes).toHaveLength(0);
    expect(previews.filter((n) => n > 0).length).toBeGreaterThan(0);
    // the committed shape is untouched while the working copy moves
    expect(m.doodl.getShapes()[0]).toMatchObject({ x: 10 });

    pointer(m.canvas, "up", 45, 20);
    expect(changes).toHaveLength(1);
    expect(changes[0]![0]).toMatchObject({ id: "a", x: 35 });
  });

  it("a click on a selected mark without dragging records nothing", () => {
    m = mountDoodl();
    m.doodl.setShapes([rect("a", 10, 10, 30, 30)]);
    m.doodl.select(["a"]);
    click(m.canvas, 20, 20);
    expect(m.doodl.canUndo()).toBe(false);
  });
});

describe("bounds in page units (devicePixelRatio 2)", () => {
  it("a draw past the canvas is clamped to the page, not to the device-pixel buffer", () => {
    setDevicePixelRatio(2);
    m = mountDoodl({ initialTool: "rect" }, 200, 100);
    expect(m.canvas.width).toBe(400); // buffer is CSS size × DPR
    drag(m.canvas, [10, 10], [300, 300]);
    expect(m.doodl.getShapes()[0]).toMatchObject({ x: 10, y: 10, width: 190, height: 90 });
  });

  it("a move past the edge keeps the mark on the page", () => {
    setDevicePixelRatio(2);
    m = mountDoodl({ clampInput: false }, 200, 100);
    m.doodl.setShapes([rect("a", 10, 10, 30, 30)]);
    m.doodl.select(["a"]);
    drag(m.canvas, [20, 20], [400, 300]);
    const moved = m.doodl.getShapes()[0] as RectShape;
    expect(moved.x + moved.width).toBeLessThanOrEqual(200);
    expect(moved.y + moved.height).toBeLessThanOrEqual(100);
  });

  it("scale divides the canvas size into page units", () => {
    m = mountDoodl({ scale: 2 }, 200, 100);
    const info = m.doodl.getDocument().getPageInfo("main");
    expect(info).toMatchObject({ width: 100, height: 50 });
  });
});

describe("captured text", () => {
  it("is not wiped to an empty string by a text layer with nothing rendered", () => {
    const layer = document.createElement("div");
    document.body.appendChild(layer);
    m = mountDoodl({ textLayer: layer });
    m.doodl.setShapes([rect("a", 10, 10, 30, 30, { text: "Total due" })]);
    m.doodl.select(["a"]);
    drag(m.canvas, [20, 20], [40, 30]);
    const moved = m.doodl.getShapes()[0] as RectShape;
    expect(moved.x).toBe(30);
    expect(moved.text).toBe("Total due");
    layer.remove();
  });

  it("host setShapes and addShape keep the text they carry", () => {
    const layer = document.createElement("div");
    layer.textContent = "something else entirely";
    document.body.appendChild(layer);
    m = mountDoodl({ textLayer: layer });
    m.doodl.setShapes([rect("a", 10, 10, 30, 30, { text: "kept" })]);
    m.doodl.addShape(rect("b", 50, 10, 30, 30, { text: "also kept" }));
    const byId = new Map(m.doodl.getShapes().map((s) => [s.id, s.text]));
    expect(byId.get("a")).toBe("kept");
    expect(byId.get("b")).toBe("also kept");
    layer.remove();
  });
});

describe("approved behaviour changes", () => {
  it("Escape with nothing in progress clears the selection", () => {
    m = mountDoodl({ initialTool: "rect" });
    drag(m.canvas, [10, 10], [40, 40]);
    expect(m.doodl.getSelectedIds()).toHaveLength(1);
    key(window, "Escape");
    expect(m.doodl.getSelectedIds()).toEqual([]);
  });

  it("undo restores the selection from before the action", () => {
    m = mountDoodl({ initialTool: "rect" });
    drag(m.canvas, [10, 10], [40, 40]);
    const first = m.doodl.getSelectedIds();
    drag(m.canvas, [100, 10], [140, 40]);
    m.doodl.undo();
    expect(m.doodl.getSelectedIds()).toEqual(first);
  });

  it("undo reverts only its own action: a shape the host added since stays", () => {
    m = mountDoodl({ initialTool: "rect" });
    drag(m.canvas, [10, 10], [40, 40]);
    const drawn = m.doodl.getShapes()[0]!;
    m.doodl.setShapes([drawn, rect("host", 100, 10, 20, 20)]);
    m.doodl.undo();
    expect(m.doodl.getShapes().map((s) => s.id)).toEqual(["host"]);
  });

  it("changing tool finishes an open polygon with 3+ points", () => {
    m = mountDoodl({ initialTool: "polygon" });
    click(m.canvas, 10, 10);
    pointer(m.canvas, "move", 80, 10);
    click(m.canvas, 80, 10);
    pointer(m.canvas, "move", 80, 80);
    click(m.canvas, 80, 80);
    m.doodl.setTool("select");
    const shapes = m.doodl.getShapes() as PolygonShape[];
    expect(shapes).toHaveLength(1);
    expect(shapes[0]!.points).toEqual([
      { x: 10, y: 10 },
      { x: 80, y: 10 },
      { x: 80, y: 80 },
    ]);
  });

  it("a polygon closed on its start point commits once", () => {
    m = mountDoodl({ initialTool: "polygon" });
    const changes: unknown[] = [];
    m.doodl.on("shapesChange", (s) => changes.push(s));
    for (const [x, y] of [
      [10, 10],
      [80, 10],
      [80, 80],
      [11, 11],
    ] as const) {
      pointer(m.canvas, "move", x, y);
      click(m.canvas, x, y);
    }
    expect(changes).toHaveLength(1);
    expect((m.doodl.getShapes()[0] as PolygonShape).points).toHaveLength(3);
    expect(m.doodl.getDocument().gesture).toBeNull();
  });

  it("output shapes carry no internal page tag", () => {
    m = mountDoodl({ initialTool: "rect" });
    const seen: DrawShape[][] = [];
    m.doodl.on("shapesChange", (s) => seen.push(s));
    drag(m.canvas, [10, 10], [40, 40]);
    expect(seen[0]![0]).not.toHaveProperty("pageId");
    expect(m.doodl.getShapes()[0]).not.toHaveProperty("pageId");
  });
});

describe("a press on a mark moves it, selected or not", () => {
  it("draw, switch to select, press and drag at once: one move, one undo", () => {
    m = mountDoodl({ initialTool: "rect" });
    drag(m.canvas, [10, 10], [50, 40], {}, 8);
    const drawn = m.doodl.getShapes()[0] as RectShape;
    expect(m.doodl.getSelectedIds()).toEqual([drawn.id]);
    m.doodl.setTool("select");
    pointer(m.canvas, "move", 30, 25);
    drag(m.canvas, [30, 25], [110, 25], {}, 8);
    expect(m.doodl.getShapes()[0]).toMatchObject({ id: drawn.id, x: drawn.x + 80 });
    expect(m.doodl.getDocument().undoCount).toBe(2);
    expect(m.doodl.getDocument().gesture).toBeNull();
    m.doodl.undo();
    expect(m.doodl.getShapes()[0]).toMatchObject({ id: drawn.id, x: drawn.x });
  });

  it("after the selection was cleared, the next press still drags", () => {
    m = mountDoodl({ initialTool: "rect" });
    drag(m.canvas, [10, 10], [50, 40], {}, 8);
    const drawn = m.doodl.getShapes()[0] as RectShape;
    m.doodl.deselectAll();
    expect(m.doodl.getSelectedIds()).toEqual([]);
    m.doodl.setTool("select");
    drag(m.canvas, [30, 25], [110, 25], {}, 8);
    expect(m.doodl.getShapes()[0]).toMatchObject({ id: drawn.id, x: drawn.x + 80 });
    expect(m.doodl.getSelectedIds()).toEqual([drawn.id]);
    m.doodl.undo();
    expect(m.doodl.getShapes()[0]).toMatchObject({ id: drawn.id, x: drawn.x });
  });

  it("a press on an unselected mark without a drag selects it and records nothing", () => {
    m = mountDoodl();
    m.doodl.setShapes([rect("a", 10, 10, 30, 30)]);
    click(m.canvas, 20, 20);
    expect(m.doodl.getSelectedIds()).toEqual(["a"]);
    expect(m.doodl.canUndo()).toBe(false);
  });

  it("a Shift press on an unselected mark adds it and does not drag", () => {
    m = mountDoodl();
    m.doodl.setShapes([rect("a", 10, 10, 30, 30), rect("b", 100, 10, 30, 30)]);
    m.doodl.select(["a"]);
    drag(m.canvas, [110, 20], [150, 20], { shift: true });
    expect(m.doodl.getSelectedIds().sort()).toEqual(["a", "b"]);
    expect(m.doodl.getShapes().map((s) => (s as RectShape).x)).toEqual([10, 100]);
  });

  it("a mark that is not editable is selected but not moved", () => {
    m = mountDoodl();
    m.doodl.setShapes([rect("a", 10, 10, 30, 30, { behavior: "anchored" })]);
    drag(m.canvas, [20, 20], [80, 20]);
    expect(m.doodl.getSelectedIds()).toEqual(["a"]);
    expect((m.doodl.getShapes()[0] as RectShape).x).toBe(10);
  });
});

describe("a host sync keeps the surviving selection", () => {
  it("a sync that still holds the selected mark keeps it selected and emits no selectionChange", () => {
    m = mountDoodl({ initialTool: "rect" });
    drag(m.canvas, [10, 10], [50, 40], {}, 8);
    const drawn = m.doodl.getShapes()[0] as RectShape;
    const selections: string[][] = [];
    const changes: DrawShape[][] = [];
    m.doodl.on("selectionChange", (ids) => selections.push(ids));
    m.doodl.on("shapesChange", (s) => changes.push(s));
    m.doodl.setShapes([{ ...drawn }, rect("host", 100, 10, 20, 20)]);
    expect(m.doodl.getSelectedIds()).toEqual([drawn.id]);
    expect(selections).toHaveLength(0);
    expect(changes).toHaveLength(1);
  });

  it("a sync without the selected mark drops it with exactly one selectionChange", () => {
    m = mountDoodl();
    m.doodl.setShapes([rect("a", 10, 10, 30, 30), rect("b", 100, 10, 30, 30)]);
    m.doodl.select(["a", "b"]);
    const selections: string[][] = [];
    m.doodl.on("selectionChange", (ids) => selections.push(ids));
    m.doodl.setShapes([rect("b", 100, 10, 30, 30)]);
    expect(m.doodl.getSelectedIds()).toEqual(["b"]);
    expect(selections).toEqual([["b"]]);
    m.doodl.setShapes([]);
    expect(m.doodl.getSelectedIds()).toEqual([]);
    expect(selections).toEqual([["b"], []]);
  });

  it("a sync with no selection emits no selectionChange", () => {
    m = mountDoodl();
    const selections: string[][] = [];
    m.doodl.on("selectionChange", (ids) => selections.push(ids));
    m.doodl.setShapes([rect("a", 10, 10, 30, 30)]);
    expect(selections).toHaveLength(0);
  });

  it("the press after a draw and a same-mark host sync drags at once", () => {
    m = mountDoodl({ initialTool: "rect" });
    drag(m.canvas, [10, 10], [50, 40], {}, 8);
    const drawn = m.doodl.getShapes()[0] as RectShape;
    m.doodl.setShapes(m.doodl.getShapes());
    m.doodl.setTool("select");
    drag(m.canvas, [30, 25], [110, 25], {}, 8);
    expect(m.doodl.getShapes()[0]).toMatchObject({ id: drawn.id, x: drawn.x + 80 });
  });
});
