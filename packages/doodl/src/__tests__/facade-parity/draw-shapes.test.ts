// @vitest-environment jsdom
/**
 * Facade parity, part 2: drawing each kind of shape with the mouse (and, for
 * the kinds with no tool, adding it through the API).
 *
 * Pinned today (n-uf/doodl#95, stage 0): what each tool makes, the style it
 * takes, that the new shape is selected, the one undo step, and the events in
 * their order. The text marker and its eraser need a browser selection; their
 * facade behaviour is pinned by `text-highlight-erase.test.ts` and
 * `selection-driver*.test.ts` (see README.md in this directory).
 */

import { describe, expect, test, vi } from "vitest";
import { DEFAULT_SHAPE_STYLE, HIGHLIGHT_STYLE } from "../../types/style";
import { byEngine, click, dblclick, down, drag, lastShape, make, mountTextLayer, move, press, tap, up, useRig } from "./harness";

useRig();

const ID = /^shape-\d+-[a-z0-9]{6}$/;

/**
 * The events of one finished drawing: a step, the shape, the state, then the new shape selected.
 * TODAY: the order retires at stage 6; ruled (section 14): shapes, state, selection, history
 * (`event-order-ruled.test.ts`, RULED.md). Every use of DRAWN and the two `historyChange` first lists below retire with it.
 */
const DRAWN = byEngine(
  ["historyChange", "shapesChange", "stateChange", "selectionChange"],
  ["shapesChange", "stateChange", "selectionChange", "historyChange"]
);

/**
 * On the facade an open polygon's last point can be taken back by undo (owner, 2026-12-07,
 * "Remove the last point"), so `historyChange` tells when one opens and when it ends without
 * a step; the old class fires nothing while a polygon is under way.
 */
const OPENED = byEngine([], [{ name: "historyChange", canUndo: true, canRedo: false }]);
const DROPPED = byEngine([], [...OPENED, { name: "historyChange", canUndo: false, canRedo: false }]);
const POLYGON_DRAWN = byEngine(DRAWN, ["historyChange", ...DRAWN]);

describe("each tool makes its shape", () => {
  test("rect: from the press to the release, with the drawing style", () => {
    const { doodl, canvas } = make({ initialTool: "rect" });
    drag(canvas, [50, 50], [150, 120]);
    const rect = lastShape(doodl);
    expect(rect).toMatchObject({ type: "rect", x: 50, y: 50, width: 100, height: 70, style: DEFAULT_SHAPE_STYLE });
    expect(rect.id).toMatch(ID);
  });

  test("rect: dragged up and to the left it is still a rect with a positive size", () => {
    const { doodl, canvas } = make({ initialTool: "rect" });
    drag(canvas, [150, 120], [50, 50]);
    expect(lastShape(doodl)).toMatchObject({ type: "rect", x: 50, y: 50, width: 100, height: 70 });
  });

  test("ellipse: the box of the drag, as a centre and two radii", () => {
    const { doodl, canvas } = make({ initialTool: "ellipse" });
    drag(canvas, [50, 50], [150, 120]);
    expect(lastShape(doodl)).toMatchObject({ type: "ellipse", cx: 100, cy: 85, rx: 50, ry: 35, style: DEFAULT_SHAPE_STYLE });
  });

  test("Shift makes a square or a circle, Alt draws from the centre, both draw a centred square", () => {
    const cases: Array<[MouseEventInit, Record<string, number>, Record<string, number>]> = [
      [{ shiftKey: true }, { x: 100, y: 100, width: 80, height: 80 }, { cx: 140, cy: 140, rx: 40, ry: 40 }],
      [{ altKey: true }, { x: 20, y: 70, width: 160, height: 60 }, { cx: 100, cy: 100, rx: 80, ry: 30 }],
      [{ shiftKey: true, altKey: true }, { x: 20, y: 20, width: 160, height: 160 }, { cx: 100, cy: 100, rx: 80, ry: 80 }],
    ];
    for (const [modifiers, rect, ellipse] of cases) {
      const r = make({ initialTool: "rect" });
      drag(r.canvas, [100, 100], [180, 130], modifiers);
      expect(lastShape(r.doodl), JSON.stringify(modifiers)).toMatchObject(rect);
      const e = make({ initialTool: "ellipse" });
      drag(e.canvas, [100, 100], [180, 130], modifiers);
      expect(lastShape(e.doodl), JSON.stringify(modifiers)).toMatchObject(ellipse);
    }
  });

  test("freehand: the points the pointer passed, open, simplified; the release position is not one of them", () => {
    const { doodl, canvas } = make({ initialTool: "freehand" });
    down(canvas, 10, 10);
    move(40, 40);
    move(80, 20);
    up(100, 50);
    expect(lastShape(doodl)).toMatchObject({
      type: "freehand",
      closed: false,
      points: [
        { x: 10, y: 10 },
        { x: 40, y: 40 },
        { x: 80, y: 20 },
      ],
      style: DEFAULT_SHAPE_STYLE,
    });
  });

  test("freehand: a long wobbly stroke keeps its ends and is simplified to fewer points", () => {
    const { doodl, canvas } = make({ initialTool: "freehand" });
    down(canvas, 10, 10);
    for (let i = 1; i <= 30; i++) move(10 + i * 5, 10 + Math.sin(i / 3) * 20);
    up(160, 10);
    const { points } = lastShape(doodl) as unknown as { points: Array<{ x: number; y: number }> };
    expect(points.length).toBeLessThan(31);
    expect(points.length).toBeGreaterThanOrEqual(3);
    expect(points[0]).toEqual({ x: 10, y: 10 });
    expect(points[points.length - 1]!.x).toBe(160);
  });

  test("highlight: a closed freehand with the highlighter style, whatever the drawing style is", () => {
    const { doodl, canvas } = make({ initialTool: "highlight", initialStyle: { stroke: "#ff0000", strokeWidth: 9 } });
    drag(canvas, [50, 50], [150, 120]);
    const mark = lastShape(doodl);
    expect(mark).toMatchObject({ type: "freehand", closed: true, style: HIGHLIGHT_STYLE });
    expect(mark.style).toMatchObject({ stroke: "none", blendMode: "multiply" });
  });

  test("polygon: each click adds a vertex; a double-click closes it", () => {
    const { doodl, canvas, log } = make({ initialTool: "polygon" });
    tap(canvas, 50, 50);
    tap(canvas, 150, 50);
    tap(canvas, 150, 120);
    // nothing exists while the polygon is under way; on the facade, undo can take back a point
    expect(doodl.getAllShapes()).toEqual([]);
    expect(log.events).toEqual(OPENED);
    dblclick(canvas, 150, 120);
    expect(lastShape(doodl)).toMatchObject({
      type: "polygon",
      points: [
        { x: 50, y: 50 },
        { x: 150, y: 50 },
        { x: 150, y: 120 },
      ],
      style: DEFAULT_SHAPE_STYLE,
    });
    expect(log.names()).toEqual(POLYGON_DRAWN);
  });

  test("polygon: a click near the first vertex closes it, and the closing click adds no vertex", () => {
    const { doodl, canvas } = make({ initialTool: "polygon" });
    tap(canvas, 50, 50);
    tap(canvas, 150, 50);
    tap(canvas, 150, 120);
    tap(canvas, 52, 51);
    expect((lastShape(doodl) as unknown as { points: unknown[] }).points).toHaveLength(3);
  });

  test("polygon: a double-click on fewer than three vertices makes nothing", () => {
    const { doodl, canvas, log } = make({ initialTool: "polygon" });
    tap(canvas, 50, 50);
    tap(canvas, 150, 50);
    dblclick(canvas, 150, 50);
    expect(doodl.getAllShapes()).toEqual([]);
    expect(log.events).toEqual(DROPPED);
  });

  test("polygon: Escape cancels the polygon under way and the key is the instance's", () => {
    const { doodl, canvas, log } = make({ initialTool: "polygon" });
    tap(canvas, 50, 50);
    tap(canvas, 150, 50);
    expect(press(document.body, "Escape")).toBe(true);
    dblclick(canvas, 150, 50);
    expect(doodl.getAllShapes()).toEqual([]);
    expect(log.events).toEqual(DROPPED);
  });

  test("text: the tool asks for the text, trims it and places it where the press was", () => {
    vi.stubGlobal("prompt", () => "  ab  ");
    const { doodl, canvas } = make({ initialTool: "text" });
    click(canvas, 60, 70);
    expect(lastShape(doodl)).toMatchObject({
      type: "text",
      text: "ab",
      x: 60,
      y: 70,
      fontSize: 16,
      fontFamily: "sans-serif",
      textAlign: "left",
      textBaseline: "top",
      // opaque, no outline, the drawing fill as its colour
      style: { fill: DEFAULT_SHAPE_STYLE.fill, fillOpacity: 1, stroke: "none", strokeWidth: 0 },
    });
  });

  test("text: an empty answer or a cancelled prompt makes nothing", () => {
    for (const answer of [null, "", "   "]) {
      vi.stubGlobal("prompt", () => answer);
      const { doodl, canvas, log } = make({ initialTool: "text" });
      click(canvas, 60, 70);
      expect(doodl.getAllShapes(), String(answer)).toEqual([]);
      expect(log.events).toEqual([]);
    }
  });
});

describe("a finished drawing", () => {
  const tools = [
    ["rect", (canvas: HTMLCanvasElement) => drag(canvas, [50, 50], [150, 120])],
    ["ellipse", (canvas: HTMLCanvasElement) => drag(canvas, [50, 50], [150, 120])],
    ["freehand", (canvas: HTMLCanvasElement) => drag(canvas, [50, 50], [150, 120])],
    ["highlight", (canvas: HTMLCanvasElement) => drag(canvas, [50, 50], [150, 120])],
    [
      "polygon",
      (canvas: HTMLCanvasElement) => {
        tap(canvas, 50, 50);
        tap(canvas, 150, 50);
        tap(canvas, 150, 120);
        dblclick(canvas, 150, 120);
      },
    ],
  ] as const;

  for (const [tool, draw] of tools) {
    test(`${tool}: one shape, selected, one undo step, events in order`, () => {
      const { doodl, canvas, log } = make({ initialTool: tool });
      draw(canvas);
      expect(doodl.getShapes()).toHaveLength(1);
      expect(doodl.getSelectedIds()).toEqual([lastShape(doodl).id]);
      const drawn = tool === "polygon" ? POLYGON_DRAWN : DRAWN;
      expect(log.names()).toEqual(drawn);
      expect(log.events[drawn.indexOf("selectionChange")]).toEqual({ name: "selectionChange", ids: [lastShape(doodl).id] });
      // the tool stays: the next press draws again
      expect(doodl.getTool()).toBe(tool);
      // one step
      expect(doodl.undo()).toBe(true);
      expect(doodl.getShapes()).toEqual([]);
      expect(doodl.canUndo()).toBe(false);
    });
  }

  test("while the pointer is down nothing exists and nothing is fired (a preview only)", () => {
    const { doodl, canvas, log } = make({ initialTool: "rect" });
    down(canvas, 50, 50);
    move(100, 100);
    move(150, 120);
    expect(doodl.getAllShapes()).toEqual([]);
    expect(log.events).toEqual([]);
    expect(doodl.canUndo()).toBe(false);
    up(150, 120);
    expect(doodl.getShapes()).toHaveLength(1);
  });

  test("a click with no drag makes no rectangle, ellipse or freehand stroke", () => {
    for (const tool of ["rect", "ellipse", "freehand"] as const) {
      const { doodl, canvas, log } = make({ initialTool: tool });
      click(canvas, 50, 50);
      expect(doodl.getAllShapes(), tool).toEqual([]);
      expect(log.events, tool).toEqual([]);
    }
  });

  test("a small drag still makes a shape: there is no minimum size", () => {
    const { doodl, canvas } = make({ initialTool: "rect" });
    drag(canvas, [50, 50], [52, 52]);
    expect(lastShape(doodl)).toMatchObject({ x: 50, y: 50, width: 2, height: 2 });
  });

  test("two drawings are two steps and two shapes; the second is the selected one", () => {
    const { doodl, canvas } = make({ initialTool: "rect" });
    drag(canvas, [10, 10], [60, 60]);
    drag(canvas, [100, 100], [160, 160]);
    expect(doodl.getShapes()).toHaveLength(2);
    expect(doodl.getSelectedIds()).toEqual([lastShape(doodl).id]);
    expect(doodl.undo()).toBe(true);
    expect(doodl.getShapes()).toHaveLength(1);
    expect(doodl.undo()).toBe(true);
    expect(doodl.canUndo()).toBe(false);
  });

  test("a read-only instance draws nothing", () => {
    const { doodl, canvas, log } = make({ readOnly: true });
    drag(canvas, [50, 50], [150, 120]);
    expect(doodl.getAllShapes()).toEqual([]);
    expect(log.events).toEqual([]);
  });

  test("the right button draws nothing", () => {
    const { doodl, canvas } = make({ initialTool: "rect" });
    drag(canvas, [50, 50], [150, 120], { button: 2 });
    expect(doodl.getAllShapes()).toEqual([]);
  });
});

describe("shapes with no drawing tool come in through the API", () => {
  test("a text highlight and a region are added as they are: kept, not selected, one step each", () => {
    const { doodl, log } = make();
    doodl.addShape({
      id: "h1",
      type: "text-highlight",
      rects: [{ x: 10, y: 10, width: 80, height: 12 }],
      text: "host text",
      style: { fill: "#ff0" },
    } as never);
    doodl.addShape({ id: "g1", type: "region", rects: [{ x: 10, y: 100, width: 40, height: 20 }], style: {} } as never);
    expect(doodl.getShapes().map((s) => s.id)).toEqual(["h1", "g1"]);
    expect(doodl.getSelectedIds()).toEqual([]);
    // TODAY order, retires at stage 6 (ruled: shapes, state, history for each)
    expect(log.names()).toEqual(
      byEngine(
        ["historyChange", "shapesChange", "stateChange", "historyChange", "shapesChange", "stateChange"],
        ["shapesChange", "stateChange", "historyChange", "shapesChange", "stateChange", "historyChange"]
      )
    );
  });

  // RULED (flips at stage 7, package B; section 14 item 7, section 4): the merged mark's text is in reading order.
  // With no text layer the texts are joined in the order of the rects, and the mark gets `textStale: true` because
  // the merged rects overlapped (the overlap may repeat chars). Fails today: "second first", no textStale.
  test.fails("RULED (flips at stage 7): a merged highlight's text is in reading order; with no text layer it is joined that way and marked textStale", () => {
    const { doodl } = make();
    const hl = (id: string, x: number, text: string): never =>
      ({ id, type: "text-highlight", rects: [{ x, y: 10, width: 50, height: 12 }], text, style: {} }) as never;
    doodl.addShape(hl("h1", 10, "first"));
    doodl.addShape(hl("h2", 40, "second")); // overlaps h1, and lies to its right
    expect(doodl.getShapes().map((s) => s.id)).toEqual(["h2"]);
    expect(lastShape(doodl)).toMatchObject({ text: "first second", textStale: true, rects: [{ x: 10, y: 10, width: 80, height: 12 }] });
    // the merge itself stays: the new highlight's id, one undo step per addShape
    expect(doodl.undo()).toBe(true);
    expect(doodl.getShapes().map((s) => s.id)).toEqual(["h1"]);
  });

  // RULED (flips at stage 7; section 14 item 7, section 4 rule 1): with a text layer the merged mark re-reads its
  // text from its merged rects, in reading order, and is not stale. Fails today (the texts are joined as given).
  test.fails("RULED (flips at stage 7): with a text layer a merged highlight re-reads its text from the merged rects", () => {
    const { doodl } = make({ textLayer: mountTextLayer("hello brave new world") });
    const hl = (id: string, x: number, width: number, text: string): never =>
      ({ id, type: "text-highlight", rects: [{ x, y: 0, width, height: 20 }], text, style: {} }) as never;
    doodl.addShape(hl("h1", 0, 50, "hello")); // x 0..50: chars 0..4 ("hello")
    doodl.addShape(hl("h2", 40, 70, "second")); // x 40..110: chars 4..10 ("o brave"), overlaps h1
    expect(doodl.getShapes().map((s) => s.id)).toEqual(["h2"]);
    // merged x 0..110 = chars 0..10, read char by char: "hello brave"
    expect(lastShape(doodl)).toMatchObject({ text: "hello brave", rects: [{ x: 0, y: 0, width: 110, height: 20 }] });
    expect(lastShape(doodl).textStale).toBeUndefined();
    // one undo step per addShape, merged or not (as the TODAY test below)
    expect(doodl.undo()).toBe(true);
    expect(doodl.getShapes().map((s) => s.id)).toEqual(["h1"]);
  });

  // TODAY. Retires at stage 7 (the text order of a merge, section 14 item 7). What does not change with it, the
  // merged id, the joined rects and one undo step per addShape, is also checked by the two RULED tests above. "Apart
  // they stay two" is only here, so the stage 7 change keeps that part of this test (rewritten, not deleted).
  test("TODAY (retires at stage 7): overlapping text highlights merge into the new one (its id, its text, the joined rects); apart they stay two", () => {
    const { doodl } = make();
    const hl = (id: string, x: number, text: string): never =>
      ({ id, type: "text-highlight", rects: [{ x, y: 10, width: 50, height: 12 }], text, style: {} }) as never;
    doodl.addShape(hl("h1", 10, "first"));
    doodl.addShape(hl("h2", 40, "second")); // overlaps h1
    expect(doodl.getShapes().map((s) => s.id)).toEqual(["h2"]);
    // the merged text is the new highlight's, then the one it absorbed: not reading order (first is on the left)
    expect(lastShape(doodl)).toMatchObject({ text: "second first", rects: [{ x: 10, y: 10, width: 80, height: 12 }] });
    doodl.addShape(hl("h3", 300, "far"));
    expect(doodl.getShapes().map((s) => s.id)).toEqual(["h2", "h3"]);
    // one undo step per addShape, merged or not
    expect(doodl.undo()).toBe(true);
    expect(doodl.getShapes().map((s) => s.id)).toEqual(["h2"]);
    expect(doodl.undo()).toBe(true);
    expect(doodl.getShapes().map((s) => s.id)).toEqual(["h1"]);
  });

  test("mergeHighlights: false keeps overlapping highlights apart", () => {
    const { doodl } = make({ mergeHighlights: false });
    const hl = (id: string, x: number): never =>
      ({ id, type: "text-highlight", rects: [{ x, y: 10, width: 50, height: 12 }], text: id, style: {} }) as never;
    doodl.addShape(hl("h1", 10));
    doodl.addShape(hl("h2", 40));
    expect(doodl.getShapes().map((s) => s.id)).toEqual(["h1", "h2"]);
  });
});
