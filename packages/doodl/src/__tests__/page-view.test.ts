// @vitest-environment jsdom
/**
 * Engine stage 4: a page view on an `AnnotationDocument`, ported from the
 * page-aware line's `doodl-page-view.test.ts` (which drove a standalone `Doodl`
 * on the page-view engine) to a view and a document, on develop's input.
 *
 * One commit per gesture, bounds in page units on high-DPI screens, stored text
 * never wiped by an unrendered text layer, polygons finishing on a tool change,
 * and the Select tool's press rules. A rule the page-aware line pinned and the
 * ruling changed is not ported as it was (facade-parity/RULED.md: the "Stage 4"
 * section, its "Not ported" list, and the table of page-aware tests before it).
 */

import { describe, expect, it } from "vitest";
import type { PolygonShape } from "../shapes/polygon/types";
import type { RectShape } from "../shapes/rect/types";
import type { DrawShape } from "../types";
import {
  click,
  down,
  drag,
  hover,
  mountView,
  move,
  rect,
  setDevicePixelRatio,
  up,
  useViewRig,
} from "./page-view-harness";

useViewRig();

const shapesOf = (doc: ReturnType<typeof mountView>["doc"]): DrawShape[] => [
  ...doc.getPageShapes("p"),
];

describe("one commit per gesture", () => {
  it("drawing emits one shapesChange and one history step", () => {
    const { doc, canvas } = mountView({ doc: { tool: "rect" } });
    const changes: unknown[] = [];
    doc.on("shapesChange", (e) => changes.push(e));
    drag(canvas, [10, 10], [60, 40], 8);
    expect(changes).toHaveLength(1);
    expect(doc.undoCount).toBe(1);
    expect(doc.gesture).toBeNull();
  });

  it("a move emits no shapesChange until pointer-up, then exactly one", () => {
    const { doc, canvas } = mountView();
    doc.setPageShapes("p", [rect("a", 10, 10, 30, 30)]);
    doc.select(["a"]);
    const changes: unknown[] = [];
    doc.on("shapesChange", (e) => changes.push(e));
    const previews: number[] = [];
    doc.on("gesturePreview", (e) => previews.push(e.shapes.length));

    down(canvas, 20, 20);
    for (let i = 1; i <= 5; i++) move(20 + i * 5, 20);
    expect(changes).toHaveLength(0);
    expect(previews.filter((n) => n > 0).length).toBeGreaterThan(0);
    // the committed shape is untouched while the working copy moves
    expect(shapesOf(doc)[0]).toMatchObject({ x: 10 });

    up(45, 20);
    expect(changes).toHaveLength(1);
    expect(shapesOf(doc)[0]).toMatchObject({ id: "a", x: 35 });
    expect(doc.undoCount).toBe(1);
  });

  it("a click on a selected mark without dragging records nothing", () => {
    const { doc, canvas } = mountView();
    doc.setPageShapes("p", [rect("a", 10, 10, 30, 30)]);
    doc.select(["a"]);
    click(canvas, 20, 20);
    expect(doc.canUndo()).toBe(false);
    expect(doc.gesture).toBeNull();
  });
});

describe("bounds in page units (devicePixelRatio 2)", () => {
  it("a draw past the canvas is clamped to the page, not to the device-pixel buffer", () => {
    setDevicePixelRatio(2);
    const { doc, canvas } = mountView({ doc: { tool: "rect" } });
    expect(canvas.width).toBe(400); // the buffer is CSS size x DPR
    drag(canvas, [10, 10], [300, 300]);
    expect(shapesOf(doc)[0]).toMatchObject({ x: 10, y: 10, width: 190, height: 90 });
  });

  it("a move past the edge keeps the mark on the page", () => {
    setDevicePixelRatio(2);
    const { doc, canvas } = mountView({ view: { clampInput: false } });
    doc.setPageShapes("p", [rect("a", 10, 10, 30, 30)]);
    doc.select(["a"]);
    drag(canvas, [20, 20], [400, 300]);
    const moved = shapesOf(doc)[0] as RectShape;
    expect(moved.x + moved.width).toBeLessThanOrEqual(200);
    expect(moved.y + moved.height).toBeLessThanOrEqual(100);
  });

  it("scale divides the canvas size into page units", () => {
    const { doc } = mountView({ view: { scale: 2 } });
    expect(doc.getPageInfo("p")).toMatchObject({ width: 100, height: 50 });
  });

  it("a page the host defined keeps its size (the host's page size wins)", () => {
    const { doc, view } = mountView({ doc: { pages: [{ id: "p", width: 500, height: 300 }] } });
    expect(doc.getPageInfo("p")).toMatchObject({ width: 500, height: 300 });
    expect(view.getPageSize()).toEqual({ width: 500, height: 300 });
  });
});

describe("captured text", () => {
  it("is not wiped to an empty string by a text layer with nothing rendered", () => {
    const layer = document.createElement("div");
    document.body.appendChild(layer);
    const { doc, canvas } = mountView({ view: { textLayer: layer } });
    doc.setPageShapes("p", [rect("a", 10, 10, 30, 30, { text: "Total due" })]);
    doc.select(["a"]);
    drag(canvas, [20, 20], [40, 30]);
    const moved = shapesOf(doc)[0] as RectShape;
    expect(moved.x).toBe(30);
    expect(moved.text).toBe("Total due");
  });

  it("a host sync keeps the text it carries (the view reads no text for a host)", () => {
    const layer = document.createElement("div");
    layer.textContent = "something else entirely";
    document.body.appendChild(layer);
    const { doc } = mountView({ view: { textLayer: layer } });
    doc.setPageShapes("p", [
      rect("a", 10, 10, 30, 30, { text: "kept" }),
      rect("b", 50, 10, 30, 30, { text: "also kept" }),
    ]);
    const byId = new Map(shapesOf(doc).map((s) => [s.id, s.text]));
    expect(byId.get("a")).toBe("kept");
    expect(byId.get("b")).toBe("also kept");
  });
});

describe("polygons", () => {
  it("changing tool finishes an open polygon with 3+ points", () => {
    const { doc, canvas } = mountView({ doc: { tool: "polygon" } });
    click(canvas, 10, 10);
    hover(canvas, 80, 10);
    click(canvas, 80, 10);
    hover(canvas, 80, 80);
    click(canvas, 80, 80);
    doc.setTool("select");
    const shapes = shapesOf(doc) as PolygonShape[];
    expect(shapes).toHaveLength(1);
    expect(shapes[0]!.points).toEqual([
      { x: 10, y: 10 },
      { x: 80, y: 10 },
      { x: 80, y: 80 },
    ]);
  });

  it("a polygon closed on its start point commits once", () => {
    const { doc, canvas } = mountView({ doc: { tool: "polygon" } });
    const changes: unknown[] = [];
    doc.on("shapesChange", (e) => changes.push(e));
    for (const [x, y] of [
      [10, 10],
      [80, 10],
      [80, 80],
      [11, 11],
    ] as const) {
      hover(canvas, x, y);
      click(canvas, x, y);
    }
    expect(changes).toHaveLength(1);
    expect((shapesOf(doc)[0] as PolygonShape).points).toHaveLength(3);
    expect(doc.gesture).toBeNull();
  });
});

describe("the Select tool's press", () => {
  it("draw, switch to select, press and drag at once: one move, one undo", () => {
    const { doc, canvas } = mountView({ doc: { tool: "rect" } });
    drag(canvas, [10, 10], [50, 40], 8);
    const drawn = shapesOf(doc)[0] as RectShape;
    expect(doc.getSelection().ids).toEqual([drawn.id]);
    doc.setTool("select");
    move(30, 25);
    drag(canvas, [30, 25], [110, 25], 8);
    expect(shapesOf(doc)[0]).toMatchObject({ id: drawn.id, x: drawn.x + 80 });
    expect(doc.undoCount).toBe(2);
    expect(doc.gesture).toBeNull();
    doc.undo();
    expect(shapesOf(doc)[0]).toMatchObject({ id: drawn.id, x: drawn.x });
  });

  // Develop's select controller (kept by the port): a press on an unselected mark selects it and
  // begins no drag; the page-aware controller dragged from the same press. RULED.md lists it.
  it("a press on an unselected mark selects it, drags nothing and records nothing", () => {
    const { doc, canvas } = mountView();
    doc.setPageShapes("p", [rect("a", 10, 10, 30, 30)]);
    drag(canvas, [20, 20], [90, 20]);
    expect(doc.getSelection().ids).toEqual(["a"]);
    expect((shapesOf(doc)[0] as RectShape).x).toBe(10);
    expect(doc.canUndo()).toBe(false);
  });

  it("after the selection was cleared, the next press selects and the one after it drags", () => {
    const { doc, canvas } = mountView({ doc: { tool: "rect" } });
    drag(canvas, [10, 10], [50, 40], 8);
    const drawn = shapesOf(doc)[0] as RectShape;
    doc.clearSelection();
    doc.setTool("select");
    click(canvas, 30, 25);
    expect(doc.getSelection().ids).toEqual([drawn.id]);
    drag(canvas, [30, 25], [110, 25], 8);
    expect(shapesOf(doc)[0]).toMatchObject({ id: drawn.id, x: drawn.x + 80 });
    doc.undo();
    expect(shapesOf(doc)[0]).toMatchObject({ id: drawn.id, x: drawn.x });
  });

  it("a Shift press on an unselected mark adds it and does not drag", () => {
    const { doc, canvas } = mountView();
    doc.setPageShapes("p", [rect("a", 10, 10, 30, 30), rect("b", 100, 10, 30, 30)]);
    doc.select(["a"]);
    drag(canvas, [110, 20], [150, 20], 4, { shiftKey: true });
    expect([...doc.getSelection().ids].sort()).toEqual(["a", "b"]);
    expect(shapesOf(doc).map((s) => (s as RectShape).x)).toEqual([10, 100]);
  });

  it("a mark that is not editable is selected but not moved", () => {
    const { doc, canvas } = mountView();
    doc.setPageShapes("p", [rect("a", 10, 10, 30, 30, { behavior: "anchored" })]);
    drag(canvas, [20, 20], [80, 20]);
    drag(canvas, [20, 20], [80, 20]);
    expect(doc.getSelection().ids).toEqual(["a"]);
    expect((shapesOf(doc)[0] as RectShape).x).toBe(10);
  });

  it("a press on bare paper clears the selection, wherever the selected mark is", () => {
    const { doc, canvas } = mountView();
    doc.setPageShapes("p", [rect("a", 10, 10, 30, 30)]);
    doc.select(["a"]);
    click(canvas, 150, 80);
    expect(doc.getSelection().ids).toEqual([]);
  });
});

describe("a host sync keeps the surviving selection", () => {
  it("a sync that still holds the selected mark keeps it selected and emits no selectionChange", () => {
    const { doc, canvas } = mountView({ doc: { tool: "rect" } });
    drag(canvas, [10, 10], [50, 40], 8);
    const drawn = shapesOf(doc)[0] as RectShape;
    const selections: unknown[] = [];
    const changes: unknown[] = [];
    doc.on("selectionChange", (e) => selections.push(e));
    doc.on("shapesChange", (e) => changes.push(e));
    doc.setPageShapes("p", [{ ...drawn }, rect("host", 100, 10, 20, 20)]);
    expect(doc.getSelection().ids).toEqual([drawn.id]);
    expect(selections).toHaveLength(0);
    expect(changes).toHaveLength(1);
  });

  it("the press after a draw and a same-mark host sync drags at once", () => {
    const { doc, canvas } = mountView({ doc: { tool: "rect" } });
    drag(canvas, [10, 10], [50, 40], 8);
    const drawn = shapesOf(doc)[0] as RectShape;
    doc.setPageShapes("p", shapesOf(doc));
    doc.setTool("select");
    drag(canvas, [30, 25], [110, 25], 8);
    expect(shapesOf(doc)[0]).toMatchObject({ id: drawn.id, x: drawn.x + 80 });
  });
});

describe("the view's life", () => {
  it("destroying the view leaves the marks, the selection and the history in the document", () => {
    const { doc, view, canvas } = mountView({ doc: { tool: "rect" } });
    drag(canvas, [10, 10], [50, 40], 8);
    view.destroy();
    expect(shapesOf(doc)).toHaveLength(1);
    expect(doc.getSelection().ids).toHaveLength(1);
    expect(doc.undoCount).toBe(1);
    expect(doc.viewCount("p")).toBe(0);
  });

  it("a destroyed view draws nothing more and hears no press", () => {
    const { doc, view, canvas } = mountView({ doc: { tool: "rect" } });
    view.destroy();
    drag(canvas, [10, 10], [50, 40], 8);
    expect(shapesOf(doc)).toHaveLength(0);
  });

  it("a tool change mid-draw drops the draw: nothing is recorded", () => {
    const { doc, canvas } = mountView({ doc: { tool: "rect" } });
    down(canvas, 10, 10);
    move(60, 50);
    doc.setTool("ellipse");
    up(60, 50);
    expect(shapesOf(doc)).toHaveLength(0);
    expect(doc.canUndo()).toBe(false);
    expect(doc.gesture).toBeNull();
  });

  it("Escape (the document's command) cancels a drag and puts the mark back", () => {
    const { doc, canvas } = mountView();
    doc.setPageShapes("p", [rect("a", 10, 10, 30, 30)]);
    doc.select(["a"]);
    down(canvas, 20, 20);
    move(70, 20);
    doc.command("escape");
    up(70, 20);
    expect(shapesOf(doc)[0]).toMatchObject({ x: 10 });
    expect(doc.canUndo()).toBe(false);
  });

  it("a read-only document selects but moves nothing", () => {
    const { doc, canvas } = mountView();
    doc.setPageShapes("p", [rect("a", 10, 10, 30, 30)]);
    doc.setReadOnly(true);
    click(canvas, 20, 20);
    expect(doc.getSelection().ids).toEqual(["a"]);
    drag(canvas, [20, 20], [90, 20]);
    expect((shapesOf(doc)[0] as RectShape).x).toBe(10);
    expect(doc.gesture).toBeNull();
  });
});
